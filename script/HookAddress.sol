// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {TapeOutPolicyHook} from "../src/TapeOutPolicyHook.sol";

/// Shared by the local and mainnet deployment scripts: CREATE2 via the standard deterministic deployer
/// (0x4e59b44847b379578588920cA78FbF26c0B4956C, present on X Layer) at an address whose low bits encode
/// exactly beforeInitialize | beforeSwap.
library HookAddress {
    address internal constant CREATE2_DEPLOYER = 0x4e59b44847b379578588920cA78FbF26c0B4956C;
    address internal constant POOL_MANAGER = 0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32;
    address internal constant TAPEOUT_FACTORY = 0x1f09DAeFA827f02CBb40967cc91b259763760761;

    function flags() internal pure returns (uint160) {
        return uint160(Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_SWAP_FLAG);
    }

    function initCode() internal pure returns (bytes memory) {
        return abi.encodePacked(type(TapeOutPolicyHook).creationCode, abi.encode(POOL_MANAGER, TAPEOUT_FACTORY));
    }

    function predict(bytes32 salt) internal pure returns (address) {
        return address(uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), CREATE2_DEPLOYER, salt, keccak256(initCode()))))));
    }

    function mine() internal pure returns (bytes32 salt, address predicted) {
        for (uint256 s = 0; s < 2_000_000; s++) {
            predicted = predict(bytes32(s));
            if ((uint160(predicted) & Hooks.ALL_HOOK_MASK) == flags()) return (bytes32(s), predicted);
        }
        revert("no salt found");
    }
}
