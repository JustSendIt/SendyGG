// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

/// @notice Events of the train module, emitted qualified.
interface IKdTrainEvents {
    event TrainHealthStarted(address indexed account, uint256 indexed heroId);
    event TrainHealthEnded(address indexed account, uint256 indexed heroId, uint256 currentHealth);
    event TrainManaStarted(address indexed account, uint256 indexed heroId);
    event TrainManaEnded(address indexed account, uint256 indexed heroId, uint256 mana);
}

/**
 * @title LibKdTrain
 * @notice Storage of the train module: when each hero started health or mana
 *         training, and when it last finished mana training.
 * @dev    Ported from Omni-Kingdoms TrainFacet.sol:34-40. `meditation` and
 *         `education` were written by dead code or never, and are not kept.
 */
library LibKdTrain {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.kingdoms.train")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x396f84899f68340ed5e8e0acdef9e029b8ff0c3bb93f092abad5a2791a549e00;

    /// @dev TrainFacet.sol:74: health training lasts 30 - agility seconds, at least 10.
    uint256 internal constant HEALTH_BASE_TIME = 30;
    uint256 internal constant HEALTH_MIN_TIME = 10;
    uint256 internal constant HEALTH_MIN_TIME_AGILITY = 20;
    /// @dev TrainFacet.sol:78-79: +3 current health per session.
    uint256 internal constant HEALTH_GAIN = 3;
    /// @dev TrainFacet.sol:102: mana training lasts 300 seconds.
    uint256 internal constant MANA_TIME = 300;
    /// @dev TrainFacet.sol:107: +1 mana per session.
    uint256 internal constant MANA_GAIN = 1;
    /// @dev TrainFacet.sol:90: the next mana session may start 1 second after the last ended.
    uint256 internal constant MANA_COOLDOWN = 1;

    /// @custom:storage-location erc7201:send.kingdoms.train
    struct Storage {
        mapping(uint256 => uint256) healthStart;
        mapping(uint256 => uint256) manaStart;
        mapping(uint256 => uint256) cooldown; // when mana training last ended
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    /// @notice Seconds a health session takes for a hero with `agility`.
    function healthTime(uint256 agility) internal pure returns (uint256) {
        return agility >= HEALTH_MIN_TIME_AGILITY ? HEALTH_MIN_TIME : HEALTH_BASE_TIME - agility;
    }
}
