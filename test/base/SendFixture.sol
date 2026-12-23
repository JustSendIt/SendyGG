// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Test} from "forge-std/Test.sol";

import {Send, SendArgs} from "../../contracts/Send.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {IDiamondCut} from "../../contracts/interfaces/IDiamondCut.sol";
import {IDiamondLoupe} from "../../contracts/interfaces/IDiamondLoupe.sol";
import {IERC165} from "../../contracts/interfaces/IERC165.sol";
import {IERC173} from "../../contracts/interfaces/IERC173.sol";
import {IERC173TwoStep} from "../../contracts/interfaces/IERC173TwoStep.sol";
import {DiamondCutFacet} from "../../contracts/facets/DiamondCutFacet.sol";
import {DiamondLoupeFacet} from "../../contracts/facets/DiamondLoupeFacet.sol";
import {OwnershipFacet} from "../../contracts/facets/OwnershipFacet.sol";
import {AdminFacet} from "../../contracts/facets/AdminFacet.sol";
import {LedgerFacet} from "../../contracts/ledger/LedgerFacet.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {LedgerInit} from "../../contracts/upgradeInitializers/LedgerInit.sol";
import {MockLedgerMintFacet} from "../../contracts/mocks/MockLedgerMintFacet.sol";
import {MockSendToken} from "../../contracts/mocks/MockSendToken.sol";

/// @dev Base for every module test. `setUpSend()` deploys a Send diamond with
///      the core facets, the ERC-6909 ledger (initialised with a stand-in
///      $SEND; the test contract, which is the owner, holds all
///      1,000,000,000 of it outside the diamond), AdminFacet and the test-only
///      MockLedgerMintFacet. A module test then cuts its own
///      facets in with `cutIn` and runs its initialiser, exactly as a real
///      deployment would.
abstract contract SendFixture is Test {
    Send internal send;
    MockSendToken internal sendToken;
    address internal diamond;
    address internal owner;

    // The diamond seen through each shared interface.
    LedgerFacet internal ledger;
    AdminFacet internal admin;
    MockLedgerMintFacet internal minter;
    IDiamondCut internal cutter;
    IDiamondLoupe internal loupe;

    IDiamond.FacetCutAction internal constant ADD = IDiamond.FacetCutAction.Add;

    function setUpSend() internal {
        owner = address(this);
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](6);
        cuts[0] = IDiamond.FacetCut(address(new DiamondCutFacet()), ADD, _one(IDiamondCut.diamondCut.selector));
        cuts[1] = IDiamond.FacetCut(address(new DiamondLoupeFacet()), ADD, loupeSelectors());
        cuts[2] = IDiamond.FacetCut(address(new OwnershipFacet()), ADD, ownershipSelectors());
        cuts[3] = IDiamond.FacetCut(address(new LedgerFacet()), ADD, ledgerSelectors());
        cuts[4] = IDiamond.FacetCut(address(new AdminFacet()), ADD, adminSelectors());
        cuts[5] = IDiamond.FacetCut(address(new MockLedgerMintFacet()), ADD, mockMintSelectors());
        sendToken = new MockSendToken(10_000_000_000 ether, 0); // the real $SEND's supply
        LedgerInit init = new LedgerInit();
        send = new Send(cuts, SendArgs(owner, address(init), abi.encodeCall(LedgerInit.initLedger, (address(sendToken)))));

        diamond = address(send);
        ledger = LedgerFacet(diamond);
        admin = AdminFacet(diamond);
        minter = MockLedgerMintFacet(diamond);
        cutter = IDiamondCut(diamond);
        loupe = IDiamondLoupe(diamond);
    }

    // ------------------------------------------------------------------
    // cutting modules in
    // ------------------------------------------------------------------

    /// @dev Adds one facet's selectors and runs `init` (address(0) for none).
    function cutIn(address facet, bytes4[] memory selectors, address init, bytes memory data) internal {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](1);
        cuts[0] = IDiamond.FacetCut(facet, ADD, selectors);
        cutter.diamondCut(cuts, init, data);
    }

    /// @dev Adds several facets in one cut, then runs `init`.
    function cutIn(IDiamond.FacetCut[] memory cuts, address init, bytes memory data) internal {
        cutter.diamondCut(cuts, init, data);
    }

    // ------------------------------------------------------------------
    // funding accounts
    // ------------------------------------------------------------------

    /// @dev Gives `to` ledger ETH (deals real ETH and deposits it as `to`).
    function giveEth(address to, uint256 amount) internal {
        vm.deal(to, to.balance + amount);
        vm.prank(to);
        ledger.ledgerDepositEth{value: amount}();
    }

    /// @dev Gives `to` ledger SEND: the owner deposits real (stand-in) $SEND
    ///      into the diamond and transfers the credit.
    function giveSend(address to, uint256 amount) internal {
        sendToken.approve(diamond, amount);
        ledger.ledgerDepositSend(amount);
        ledger.transfer(to, LibLedger.SEND, amount);
    }

    /// @dev Mints any ledger id to `to` through the test-only mint facet.
    function mintTo(address to, uint256 id, uint256 amount) internal {
        minter.mockLedgerMint(to, id, amount);
    }

    function bal(address who, uint256 id) internal view returns (uint256) {
        return ledger.balanceOf(who, id);
    }

    // ------------------------------------------------------------------
    // selector lists of the shared facets
    // ------------------------------------------------------------------

    function loupeSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](5);
        s[0] = IDiamondLoupe.facets.selector;
        s[1] = IDiamondLoupe.facetFunctionSelectors.selector;
        s[2] = IDiamondLoupe.facetAddresses.selector;
        s[3] = IDiamondLoupe.facetAddress.selector;
        s[4] = IERC165.supportsInterface.selector;
    }

    function ownershipSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](5);
        s[0] = IERC173.owner.selector;
        s[1] = IERC173.transferOwnership.selector;
        s[2] = IERC173TwoStep.pendingOwner.selector;
        s[3] = IERC173TwoStep.acceptOwnership.selector;
        s[4] = IERC173TwoStep.renounceOwnership.selector;
    }

    function ledgerSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](22);
        s[0] = LedgerFacet.balanceOf.selector;
        s[1] = LedgerFacet.allowance.selector;
        s[2] = LedgerFacet.isOperator.selector;
        s[3] = LedgerFacet.transfer.selector;
        s[4] = LedgerFacet.transferFrom.selector;
        s[5] = LedgerFacet.approve.selector;
        s[6] = LedgerFacet.setOperator.selector;
        s[7] = LedgerFacet.totalSupply.selector;
        s[8] = LedgerFacet.name.selector;
        s[9] = LedgerFacet.symbol.selector;
        s[10] = LedgerFacet.decimals.selector;
        s[11] = LedgerFacet.ledgerOwnerOf.selector;
        s[12] = LedgerFacet.ledgerKindOf.selector;
        s[13] = LedgerFacet.ledgerEscrowOf.selector;
        s[14] = LedgerFacet.ledgerSendToken.selector;
        s[15] = LedgerFacet.ledgerDepositEth.selector;
        s[16] = LedgerFacet.ledgerWithdrawEth.selector;
        s[17] = LedgerFacet.ledgerDepositSend.selector;
        s[18] = LedgerFacet.ledgerWithdrawSend.selector;
        s[19] = LedgerFacet.ledgerMovedAt.selector;
        s[20] = LedgerFacet.ledgerDepositSendPreview.selector;
        s[21] = LedgerFacet.ledgerWithdrawSendPreview.selector;
    }

    function adminSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](6);
        s[0] = AdminFacet.adminSetPaused.selector;
        s[1] = AdminFacet.adminIsPaused.selector;
        s[2] = AdminFacet.adminSetTreasury.selector;
        s[3] = AdminFacet.adminTreasury.selector;
        s[4] = AdminFacet.adminSetFeeSink.selector;
        s[5] = AdminFacet.adminFeeSink.selector;
    }

    function mockMintSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](3);
        s[0] = MockLedgerMintFacet.mockLedgerMint.selector;
        s[1] = MockLedgerMintFacet.mockLedgerSetMeta.selector;
        s[2] = MockLedgerMintFacet.mockRoll.selector;
    }

    function _one(bytes4 a) internal pure returns (bytes4[] memory s) {
        s = new bytes4[](1);
        s[0] = a;
    }
}
