// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {stdStorage, StdStorage} from "forge-std/StdStorage.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {PoolSwapTest} from "@uniswap/v4-core/src/test/PoolSwapTest.sol";
import {PoolModifyLiquidityTest} from "@uniswap/v4-core/src/test/PoolModifyLiquidityTest.sol";
import {HookAddress} from "./HookAddress.sol";
import {DemoToken} from "./DemoToken.sol";

interface IFactoryView {
    function bem() external view returns (address);
}

/// LOCAL FORK ONLY (anvil forking X Layer). Refuses to run against chain 196.
///   forge script script/DeployLocal.s.sol --rpc-url local --broadcast --unlocked --sender <anvil account 0>
/// Deploys: the policy hook via the real CREATE2 deployer, two demo tokens, and v4-core's TEST routers
/// (PoolSwapTest / PoolModifyLiquidityTest; mainnet would use Universal Router / PositionManager).
/// Writes deployments/local.json and app/public/deployments/local.json.
contract DeployLocal is Script {
    using stdStorage for StdStorage;

    function run() external {
        require(block.chainid != 196, "DeployLocal refuses to run on X Layer mainnet");
        address dev = msg.sender;

        (bytes32 salt, address predicted) = HookAddress.mine();
        // BEM balance slot, discovered on the fork so the launcher can fund the dev account with anvil_setStorageAt
        address bem = IFactoryView(HookAddress.TAPEOUT_FACTORY).bem();
        uint256 bemSlot = stdstore.target(bem).sig("balanceOf(address)").with_key(dev).find();

        vm.startBroadcast();
        if (predicted.code.length == 0) {
            (bool ok, bytes memory ret) = HookAddress.CREATE2_DEPLOYER.call(abi.encodePacked(salt, HookAddress.initCode()));
            require(ok && ret.length == 20 && address(bytes20(ret)) == predicted, "CREATE2 deployment failed");
        }
        DemoToken a = new DemoToken("Demo Launch Token (local)", "LAUNCH", 18);
        DemoToken b = new DemoToken("Demo Dollar (local, 6 decimals)", "dUSD", 6);
        PoolSwapTest swapRouter = new PoolSwapTest(IPoolManager(HookAddress.POOL_MANAGER));
        PoolModifyLiquidityTest liqRouter = new PoolModifyLiquidityTest(IPoolManager(HookAddress.POOL_MANAGER));
        a.mint(dev, 10_000_000e18);
        b.mint(dev, 10_000_000e6);
        a.approve(address(swapRouter), type(uint256).max);
        b.approve(address(swapRouter), type(uint256).max);
        a.approve(address(liqRouter), type(uint256).max);
        b.approve(address(liqRouter), type(uint256).max);
        vm.stopBroadcast();

        (address t0, address t1) = address(a) < address(b) ? (address(a), address(b)) : (address(b), address(a));
        string memory o = "local";
        vm.serializeString(o, "warning", "LOCAL ANVIL FORK OF X LAYER. Nothing here exists on mainnet.");
        vm.serializeUint(o, "chainId", block.chainid);
        vm.serializeUint(o, "forkBlock", vm.envOr("FORK_BLOCK", uint256(77_561_888)));
        vm.serializeAddress(o, "hook", predicted);
        vm.serializeBytes32(o, "hookSalt", salt);
        vm.serializeAddress(o, "token0", t0);
        vm.serializeAddress(o, "token1", t1);
        vm.serializeAddress(o, "swapRouter", address(swapRouter));
        vm.serializeAddress(o, "liquidityRouter", address(liqRouter));
        vm.serializeAddress(o, "bem", bem);
        vm.serializeBytes32(o, "bemBalanceSlot", bytes32(bemSlot));
        string memory json = vm.serializeAddress(o, "devAccount", dev);
        vm.writeJson(json, "deployments/local.json");
        vm.writeJson(json, "app/public/deployments/local.json");
        console2.log("hook", predicted);
        console2.log("salt", uint256(salt));
    }
}
