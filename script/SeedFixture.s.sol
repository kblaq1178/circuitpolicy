// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {TapeOutPolicyHook} from "../src/TapeOutPolicyHook.sol";
import {PolicyCircuitCompiler as C} from "../test/utils/PolicyCircuitCompiler.sol";

interface IFactoryS {
    function createCPU(string calldata, string calldata, string calldata, uint256, uint256) external payable returns (address, address);
    function bem() external view returns (address);
    function deployFee() external view returns (uint256);
}
interface ITransistorsS { function mint(uint256 id, uint256 amount) external payable; }
interface ICircuitsS {
    function tapeout(bytes calldata nl, uint32 nIn, uint32 nOut) external payable returns (uint256);
    function TAPEOUT_FEE() external view returns (uint256);
}
interface IERC20S {
    function approve(address, uint256) external returns (bool);
    function symbol() external view returns (string memory);
}
interface ILiqRouterS {
    struct P { int24 tickLower; int24 tickUpper; int256 liquidityDelta; bytes32 salt; }
    function modifyLiquidity(PoolKey memory key, P memory params, bytes memory hookData) external payable returns (int256);
}

/// LOCAL FORK ONLY. Seeds a known Pool Explorer fixture on top of DeployLocal, through the REAL TapeOut
/// factory and the REAL v4 PoolManager: Launch Guard (kEarly 100, tMin 10,080 = 7 days, kLate 5000) published as a
/// TapeOut circuit, bound to LAUNCH/dUSD at the 1% tier (tick spacing 200: the Publish page defaults to
/// 0.30%, so the fixture never collides with the end-to-end workflow's pool), price 0.05 dUSD, liquidity added.
///   forge script script/SeedFixture.s.sol --rpc-url local --broadcast --unlocked --sender <anvil account 0>
/// Writes deployments/fixture.json and app/public/deployments/fixture.json.
contract SeedFixture is Script {
    address constant FACTORY = 0x1f09DAeFA827f02CBb40967cc91b259763760761;
    // Launch window of 7 DAYS: fork time follows the wall clock, so a 15-minute window would expire during a working
    // session and silently change what the fixture tests (the demo workflow still covers the 15-minute policy).
    uint256 constant K_EARLY = 100;
    uint256 constant T_MIN = 10_080;
    uint256 constant K_LATE = 5000;
    uint24 constant FEE = 10_000;
    int24 constant SPACING = 200;
    // sqrt(0.05 * 1e6 / 1e18) * 2^96, floor (same value the app computes with priceToSqrtX96("0.05", 18, 6))
    uint160 constant SQRT_PRICE = 17715955711429571029610;

    function run() external {
        require(block.chainid != 196, "SeedFixture refuses to run on X Layer mainnet");
        string memory dep = vm.readFile("deployments/local.json");
        TapeOutPolicyHook hook = TapeOutPolicyHook(vm.parseJsonAddress(dep, ".hook"));
        address t0 = vm.parseJsonAddress(dep, ".token0");
        address t1 = vm.parseJsonAddress(dep, ".token1");
        address liq = vm.parseJsonAddress(dep, ".liquidityRouter");
        require(keccak256(bytes(IERC20S(t0).symbol())) == keccak256("LAUNCH"), "token0 must be LAUNCH");
        address bem = IFactoryS(FACTORY).bem();

        (bytes memory nl, uint32 nIn) = C.launchGuard(K_EARLY, T_MIN, K_LATE);
        PoolKey memory key = PoolKey(Currency.wrap(t0), Currency.wrap(t1), FEE, SPACING, IHooks(address(hook)));

        vm.startBroadcast();
        // exactly the deploy fee (consumed by createCPU), so the baseline leaves NO factory allowance and the
        // end-to-end workflow exercises its own approval step
        IERC20S(bem).approve(FACTORY, IFactoryS(FACTORY).deployFee());
        (address transistors, address cpu) = IFactoryS(FACTORY).createCPU("FixtureGates", "FXG", "local fixture", 1_000_000, 1e4);
        IERC20S(bem).approve(transistors, type(uint256).max);
        ITransistorsS(transistors).mint(0, nl.length / 7);
        uint256 circuitId = ICircuitsS(cpu).tapeout{value: ICircuitsS(cpu).TAPEOUT_FEE()}(nl, nIn, 1);
        hook.bindAndInitialize(key, SQRT_PRICE, cpu, circuitId, 1e18, 5e4);
        int24 maxTick = (887272 / SPACING) * SPACING;
        ILiqRouterS(liq).modifyLiquidity(key, ILiqRouterS.P(-maxTick, maxTick, 0.5e18, bytes32(0)), "");
        vm.stopBroadcast();

        bytes32 poolId = keccak256(abi.encode(key));
        string memory o = "fixture";
        vm.serializeString(o, "warning", "LOCAL ANVIL FORK FIXTURE. Nothing here exists on mainnet.");
        vm.serializeBytes32(o, "poolId", poolId);
        vm.serializeAddress(o, "processor", cpu);
        vm.serializeUint(o, "circuitId", circuitId);
        vm.serializeUint(o, "fee", FEE);
        vm.serializeInt(o, "tickSpacing", SPACING);
        vm.serializeUint(o, "gates", nl.length / 7);
        vm.serializeUint(o, "kEarly", K_EARLY);
        vm.serializeUint(o, "tMin", T_MIN);
        vm.serializeUint(o, "kLate", K_LATE);
        vm.serializeUint(o, "initTime", block.timestamp);
        string memory json = vm.serializeBytes32(o, "netlistHash", keccak256(nl));
        vm.writeJson(json, "deployments/fixture.json");
        vm.writeJson(json, "app/public/deployments/fixture.json");
        console2.log("fixture poolId");
        console2.logBytes32(poolId);
    }
}
