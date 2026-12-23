// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibKdHero} from "../kingdoms/libraries/LibKdHero.sol";

/// @dev Test-only (agent FA). Sets a Kingdoms hero's status so staking tests
///      can check that busy heroes cannot be deposited as a boost, without
///      the Kingdoms modules. Never cut into a real diamond.
contract MockFaHeroFacet is Guarded {
    function mockTaSetHeroStatus(uint256 heroId, uint256 status) external onlyOwner {
        LibKdHero.s().heroes[heroId].status = status;
    }
}
