// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibKdHero} from "./libraries/LibKdHero.sol";
import {LibKdHeroMint, HeroBadClass} from "./libraries/LibKdHeroMint.sol";
import {LibKdHeroDrop, IKdHeroDropEvents} from "./libraries/LibKdHeroDrop.sol";

/// @notice No drop with this id exists.
error HeroDropNoSuchDrop(uint256 dropId);
/// @notice The drop's Merkle root is 0: it takes no claims.
error HeroDropClosed(uint256 dropId);
/// @notice The account has claimed this drop already (one hero per account per drop).
error HeroDropAlreadyClaimed(uint256 dropId, address account);
/// @notice The proof does not put the caller on the drop's allowlist.
error HeroDropNotAllowlisted(uint256 dropId, address account);
/// @notice Paladins come only from a drop named "Scroll".
error HeroDropNotPaladinDrop(uint256 dropId);

/**
 * @title HeroDropFacet
 * @notice Allowlist hero mints. The owner opens a drop with a Merkle root of
 *         allowed accounts and a price; each allowed account claims one hero
 *         of its chosen class, or a paladin from a drop named "Scroll".
 * @dev    Ported from Omni-Kingdoms PlayerDropFacet.sol. A claim mints through
 *         the same `LibKdHeroMint.mint` as the paid mint, with the source's
 *         fixed starting stats: there is no path (like Bridge `reMintPlayer`)
 *         that mints a hero with caller-chosen stats, and every claim needs
 *         a live drop, a valid proof for `msg.sender` and the price.
 */
contract HeroDropFacet is Guarded {
    bytes32 internal constant MODULE = "kingdoms.heroDrop";

    // ------------------------------------------------------------------
    // owner
    // ------------------------------------------------------------------

    /// @notice Opens drop `dropId` for the accounts under `merkleRoot`, at
    ///         `price` ledger ETH per claim.
    /// @dev    Ported from PlayerDropFacet.sol:225-229 and :298-302 (there gated
    ///         to a hard-coded EOA).
    function heroDropCreate(bytes32 merkleRoot, string calldata name, uint256 price)
        external
        onlyOwner
        returns (uint256 dropId)
    {
        LibKdHeroDrop.Storage storage st = LibKdHeroDrop.s();
        dropId = ++st.dropCount;
        st.drops[dropId] = LibKdHeroDrop.Drop({id: dropId, price: price, merkleRoot: merkleRoot, name: name, claims: 0});
        emit IKdHeroDropEvents.HeroDropCreated(dropId, merkleRoot, name, price);
    }

    /// @notice Replaces a drop's allowlist (0 closes it). Accounts that have
    ///         claimed stay claimed.
    function heroDropSetRoot(uint256 dropId, bytes32 merkleRoot) external onlyOwner {
        _drop(dropId).merkleRoot = merkleRoot;
        emit IKdHeroDropEvents.HeroDropRootSet(dropId, merkleRoot);
    }

    // ------------------------------------------------------------------
    // claims
    // ------------------------------------------------------------------

    /// @notice Claims the caller's hero (class 0 warrior, 1 assassin, 2 mage).
    /// @dev    Ported from PlayerDropFacet.sol:206-213 and :304-314. The price goes
    ///         to the treasury; ETH sent above it stays the caller's ledger ETH.
    function heroDropClaim(
        uint256 dropId,
        bytes32[] calldata proof,
        string calldata name,
        bool male,
        uint256 heroClass
    ) external payable whenNotPaused(MODULE) returns (uint256 heroId) {
        LibLedger.wrapValue();
        if (heroClass > LibKdHero.MAGE) revert HeroBadClass(heroClass);
        _claim(dropId, proof);
        heroId = LibKdHeroMint.mint(msg.sender, name, male, heroClass);
        emit IKdHeroDropEvents.HeroDropClaimed(dropId, msg.sender, heroId);
        LibSendPower.earn(msg.sender, LibSendPower.HERO_DROP_CLAIM, LibSendPower.ref1(dropId));
    }

    /// @notice Claims a paladin (13 in every stat) from a drop named "Scroll".
    /// @dev    Ported from PlayerDropFacet.sol:166-203, :215-223 and :338-348.
    function heroDropClaimPaladin(uint256 dropId, bytes32[] calldata proof, string calldata name, bool male)
        external
        payable
        whenNotPaused(MODULE)
        returns (uint256 heroId)
    {
        LibLedger.wrapValue();
        if (keccak256(bytes(_drop(dropId).name)) != LibKdHeroDrop.PALADIN_DROP_NAME) revert HeroDropNotPaladinDrop(dropId);
        _claim(dropId, proof);
        heroId = LibKdHeroMint.mint(msg.sender, name, male, LibKdHeroMint.PALADIN);
        emit IKdHeroDropEvents.HeroDropClaimed(dropId, msg.sender, heroId);
        LibSendPower.earn(msg.sender, LibSendPower.HERO_DROP_CLAIM, LibSendPower.ref1(dropId));
    }

    // ------------------------------------------------------------------
    // views
    // ------------------------------------------------------------------

    function heroDropCount() external view returns (uint256) {
        return LibKdHeroDrop.s().dropCount;
    }

    /// @notice Drop `dropId` (reverts for an unknown id).
    function heroDropGet(uint256 dropId) external view returns (LibKdHeroDrop.Drop memory) {
        return _drop(dropId);
    }

    function heroDropClaimed(uint256 dropId, address account) external view returns (bool) {
        return LibKdHeroDrop.s().claimed[dropId][account];
    }

    /// @notice Whether `proof` puts `account` on drop `dropId`'s allowlist.
    ///         Arguments in the order of `treasureDropCanClaim`.
    function heroDropVerify(uint256 dropId, address account, bytes32[] calldata proof) external view returns (bool) {
        bytes32 root = LibKdHeroDrop.s().drops[dropId].merkleRoot;
        return root != 0 && LibKdHeroDrop.verify(proof, root, LibKdHeroDrop.leaf(account));
    }

    /// @notice The allowlist leaf of `account`, for building trees off-chain.
    function heroDropLeaf(address account) external pure returns (bytes32) {
        return LibKdHeroDrop.leaf(account);
    }

    // ------------------------------------------------------------------
    // internals
    // ------------------------------------------------------------------

    function _drop(uint256 dropId) private view returns (LibKdHeroDrop.Drop storage d) {
        if (dropId == 0 || dropId > LibKdHeroDrop.s().dropCount) revert HeroDropNoSuchDrop(dropId);
        d = LibKdHeroDrop.s().drops[dropId];
    }

    /// @dev The checks of PlayerDropFacet.sol:208-211, then payment and the claim mark.
    function _claim(uint256 dropId, bytes32[] calldata proof) private {
        LibKdHeroDrop.Drop storage d = _drop(dropId);
        if (d.merkleRoot == 0) revert HeroDropClosed(dropId);
        LibKdHeroDrop.Storage storage st = LibKdHeroDrop.s();
        if (st.claimed[dropId][msg.sender]) revert HeroDropAlreadyClaimed(dropId, msg.sender);
        if (!LibKdHeroDrop.verify(proof, d.merkleRoot, LibKdHeroDrop.leaf(msg.sender))) {
            revert HeroDropNotAllowlisted(dropId, msg.sender);
        }
        st.claimed[dropId][msg.sender] = true;
        d.claims++;
        if (d.price != 0) LibLedger.move(msg.sender, LibGuard.treasury(), LibLedger.ETH, d.price);
    }
}
