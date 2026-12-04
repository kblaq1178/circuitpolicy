// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {VmSafe} from "forge-std/Vm.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {HookAddress} from "./HookAddress.sol";
import {TapeOutPolicyHook} from "../src/TapeOutPolicyHook.sol";

interface IFactoryCheck {
    function isCPU(address) external view returns (bool);
    function owner() external view returns (address);
}

/// X LAYER MAINNET deployment of the policy hook through the standard CREATE2 deployer.
///
/// SAFE BY DEFAULT: without --broadcast this only SIMULATES and prints the checks and the gas estimate:
///   forge script script/DeployMainnet.s.sol --rpc-url xlayer
/// Broadcasting additionally requires CONFIRM_MAINNET_DEPLOY=I_APPROVE and a signer chosen by the operator
/// (e.g. --ledger or --account). This repository never stores or asks for a private key.
contract DeployMainnet is Script {
    function run() external {
        require(block.chainid == 196, "not X Layer mainnet (chain 196)");

        // ---- pre-flight checks against live state
        require(HookAddress.POOL_MANAGER.code.length > 0, "PoolManager has no code");
        require(HookAddress.TAPEOUT_FACTORY.code.length > 0, "TapeOut factory has no code");
        require(HookAddress.CREATE2_DEPLOYER.code.length == 69, "CREATE2 deployer missing or unexpected");
        (bytes32 salt, address predicted) = HookAddress.mine();
        require(predicted.code.length == 0, "hook address already occupied");
        require((uint160(predicted) & Hooks.ALL_HOOK_MASK) == HookAddress.flags(), "permission bits");
        require(Hooks.isValidHookAddress(IHooks(predicted), 3000), "v4 rejects this hook address");

        console2.log("PoolManager      ", HookAddress.POOL_MANAGER);
        console2.log("TapeOut factory  ", HookAddress.TAPEOUT_FACTORY);
        console2.log("factory owner    ", IFactoryCheck(HookAddress.TAPEOUT_FACTORY).owner());
        console2.log("init code hash   ");
        console2.logBytes32(keccak256(HookAddress.initCode()));
        console2.log("salt             ", uint256(salt));
        console2.log("predicted hook   ", predicted);
        console2.log("init code bytes  ", HookAddress.initCode().length);

        bool approved = keccak256(bytes(vm.envOr("CONFIRM_MAINNET_DEPLOY", string("")))) == keccak256("I_APPROVE");
        if (!approved) console2.log("SIMULATION ONLY (set CONFIRM_MAINNET_DEPLOY=I_APPROVE and pass --broadcast to deploy)");

        // A reverting run() means forge broadcasts nothing.
        require(approved || !vm.isContext(VmSafe.ForgeContext.ScriptBroadcast), "refusing to broadcast without CONFIRM_MAINNET_DEPLOY=I_APPROVE");
        vm.startBroadcast();
        (bool ok, bytes memory ret) = HookAddress.CREATE2_DEPLOYER.call(abi.encodePacked(salt, HookAddress.initCode()));
        vm.stopBroadcast();
        require(ok && ret.length == 20 && address(bytes20(ret)) == predicted, "CREATE2 deployment failed");

        TapeOutPolicyHook h = TapeOutPolicyHook(predicted);
        require(h.POOL_MANAGER() == HookAddress.POOL_MANAGER && h.TAPEOUT_FACTORY() == HookAddress.TAPEOUT_FACTORY, "immutables");
        console2.log("runtime bytes    ", predicted.code.length);
    }
}
