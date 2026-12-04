// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test, console2} from "forge-std/Test.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {PoolSwapTest} from "@uniswap/v4-core/src/test/PoolSwapTest.sol";
import {PoolModifyLiquidityTest} from "@uniswap/v4-core/src/test/PoolModifyLiquidityTest.sol";

import {TapeOutDecisionAdapter} from "../src/TapeOutDecisionAdapter.sol";
import {TapeOutGateHook} from "../src/TapeOutGateHook.sol";
import {ConfigurableSizeCapHook} from "../src/ConfigurableSizeCapHook.sol";
import {TestToken} from "./utils/TestToken.sol";
import {MockProcessor} from "./utils/MockProcessor.sol";

/// Exposes the adapter's internal decision for direct negative-path tests.
contract AdapterHarness is TapeOutDecisionAdapter {
    constructor(address p, uint256 id, uint256 bits, uint256 g) TapeOutDecisionAdapter(p, id, bits, g) {}
    function decide(bytes calldata input) external view returns (bool) { return _decide(input); }
}

/// Uniswap v4 x TapeOut integration on a pinned X Layer mainnet fork.
/// Real PoolManager, real TapeOut processor; local test tokens only. Nothing is broadcast.
contract TapeOutV4HookTest is Test {
    // ---- verified addresses (Phase 4A) ----
    address constant POOL_MANAGER = 0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32; // Uniswap docs, X Layer
    address constant PROC_TG = 0xB57A16b229594393D6aed95FD3279442c470De8d;      // TapeGate processor
    uint256 constant SIZE_LE = 1;                                                // circuit: value <= cap
    uint256 constant DEFAULT_FORK_BLOCK = 77_561_888;

    // ---- policy under test: max 1.000 token per swap ----
    uint256 constant UNIT = 1e15;      // 0.001 token
    uint16 constant CAP = 1000;        // 1000 units = 1 token
    uint256 constant GAS_LIMIT = 700_000;
    int256 constant ALLOWED_IN = -0.5e18; // exact input 0.5 token -> 500 units
    int256 constant BLOCKED_IN = -2e18;   // exact input 2 tokens  -> 2000 units

    uint160 constant SQRT_PRICE_1_1 = 79228162514264337593543950336;
    uint160 constant MIN_SQRT_PRICE = 4295128739;
    uint160 constant MAX_SQRT_PRICE = 1461446703485210103287273052203988822378723970342;

    struct SwapParamsL { bool zeroForOne; int256 amountSpecified; uint160 sqrtPriceLimitX96; }
    struct TestSettingsL { bool takeClaims; bool settleUsingBurn; }
    struct LiqParamsL { int24 tickLower; int24 tickUpper; int256 liquidityDelta; bytes32 salt; }

    IPoolManager manager = IPoolManager(POOL_MANAGER);
    PoolSwapTest swapRouter;
    PoolModifyLiquidityTest liqRouter;
    TestToken t0;
    TestToken t1;
    TapeOutGateHook tapeHook;
    ConfigurableSizeCapHook solHook;
    PoolKey keyTape;
    PoolKey keySol;
    PoolKey keyNone;
    address attacker = address(0xBAD);

    function setUp() public {
        vm.createSelectFork(vm.rpcUrl("xlayer"), vm.envOr("FORK_BLOCK", DEFAULT_FORK_BLOCK));
        swapRouter = new PoolSwapTest(manager);
        liqRouter = new PoolModifyLiquidityTest(manager);

        TestToken a = new TestToken();
        TestToken b = new TestToken();
        (t0, t1) = address(a) < address(b) ? (a, b) : (b, a);
        t0.mint(address(this), 1_000_000e18);
        t1.mint(address(this), 1_000_000e18);
        t0.approve(address(swapRouter), type(uint256).max);
        t1.approve(address(swapRouter), type(uint256).max);
        t0.approve(address(liqRouter), type(uint256).max);
        t1.approve(address(liqRouter), type(uint256).max);

        tapeHook = _deployTapeHook(0x4444, PROC_TG, SIZE_LE, GAS_LIMIT);
        solHook = ConfigurableSizeCapHook(_hookAddr(0x5555));
        deployCodeTo("ConfigurableSizeCapHook.sol:ConfigurableSizeCapHook", abi.encode(POOL_MANAGER, CAP, UNIT), address(solHook));

        keyTape = _newPool(address(tapeHook));
        keySol = _newPool(address(solHook));
        keyNone = _newPool(address(0));
    }

    // ===================================================================== helpers
    function _hookAddr(uint160 salt) internal pure returns (address) {
        return address(uint160(Hooks.BEFORE_SWAP_FLAG) | (salt << 144));
    }

    function _deployTapeHook(uint160 salt, address proc, uint256 id, uint256 gasLimit) internal returns (TapeOutGateHook) {
        address addr = _hookAddr(salt);
        deployCodeTo("TapeOutGateHook.sol:TapeOutGateHook", abi.encode(POOL_MANAGER, proc, id, gasLimit, CAP, UNIT), addr);
        return TapeOutGateHook(addr);
    }

    function _newPool(address hook) internal returns (PoolKey memory key) {
        key = PoolKey({
            currency0: Currency.wrap(address(t0)),
            currency1: Currency.wrap(address(t1)),
            fee: 3000,
            tickSpacing: 60,
            hooks: IHooks(hook)
        });
        manager.initialize(key, SQRT_PRICE_1_1);
        bytes memory cd = abi.encodeWithSignature(
            "modifyLiquidity((address,address,uint24,int24,address),(int24,int24,int256,bytes32),bytes)",
            key, LiqParamsL(-887220, 887220, 100e18, bytes32(0)), bytes("")
        );
        (bool ok, bytes memory ret) = address(liqRouter).call(cd);
        if (!ok) { console2.logBytes(ret); revert("add liquidity failed"); }
    }

    function _swap(PoolKey memory key, int256 amountSpecified) internal returns (bool ok, bytes memory ret, uint256 gasUsed) {
        bytes memory cd = abi.encodeWithSignature(
            "swap((address,address,uint24,int24,address),(bool,int256,uint160),(bool,bool),bytes)",
            key, SwapParamsL(true, amountSpecified, MIN_SQRT_PRICE + 1), TestSettingsL(false, false), bytes("")
        );
        uint256 g = gasleft();
        (ok, ret) = address(swapRouter).call(cd);
        gasUsed = g - gasleft();
    }

    function _has(bytes memory hay, bytes4 sel) internal pure returns (bool) {
        if (hay.length < 4) return false;
        for (uint256 i = 0; i <= hay.length - 4; i++) {
            if (hay[i] == sel[0] && hay[i + 1] == sel[1] && hay[i + 2] == sel[2] && hay[i + 3] == sel[3]) return true;
        }
        return false;
    }

    function _bal() internal view returns (uint256, uint256) {
        return (t0.balanceOf(address(this)), t1.balanceOf(address(this)));
    }

    // ===================================================================== infrastructure
    function test_00_infrastructure() public view {
        assertEq(block.chainid, 196);
        assertGt(POOL_MANAGER.code.length, 20_000, "PoolManager code missing");
        assertEq(TapeOutGateHook.beforeSwap.selector, IHooks.beforeSwap.selector, "hook selector != v4 IHooks");
        assertEq(ConfigurableSizeCapHook.beforeSwap.selector, IHooks.beforeSwap.selector);
        assertEq(uint160(address(tapeHook)) & 0x3FFF, Hooks.BEFORE_SWAP_FLAG, "hook permission bits");
        console2.log("fork block", block.number);
    }

    function test_00b_hooklessSwapWorks() public {
        (bool ok, bytes memory ret,) = _swap(keyNone, ALLOWED_IN);
        if (!ok) console2.logBytes(ret);
        assertTrue(ok, "plain v4 swap failed: router/ABI problem, not a TapeOut problem");
    }

    // 1. valid swap permitted by the real circuit, balances move
    function test_01_validSwapPermittedByCircuit() public {
        (uint256 a0, uint256 a1) = _bal();
        (bool ok, bytes memory ret,) = _swap(keyTape, ALLOWED_IN);
        if (!ok) console2.logBytes(ret);
        assertTrue(ok, "allowed swap reverted");
        (uint256 b0, uint256 b1) = _bal();
        assertEq(a0 - b0, 0.5e18, "token0 not spent");
        assertGt(b1, a1, "token1 not received");
    }

    // 2 + 12. swap rejected by the real circuit; balances unchanged
    function test_02_rejectedSwapAndBalancesPreserved() public {
        (uint256 a0, uint256 a1) = _bal();
        (bool ok, bytes memory ret,) = _swap(keyTape, BLOCKED_IN);
        assertFalse(ok, "oversize swap was not blocked");
        assertTrue(_has(ret, TapeOutGateHook.SwapRejectedByCircuit.selector), "wrong revert reason");
        (uint256 b0, uint256 b1) = _bal();
        assertEq(a0, b0);
        assertEq(a1, b1);
    }

    function test_02b_boundaryExactlyAtCapPasses() public {
        (bool ok,,) = _swap(keyTape, -int256(uint256(CAP) * UNIT));
        assertTrue(ok, "swap exactly at cap should pass (<=)");
        (bool ok2,,) = _swap(keyTape, -int256((uint256(CAP) + 1) * UNIT));
        assertFalse(ok2, "one unit over cap should fail");
    }

    // 3. malformed circuit input is rejected by the adapter
    function test_03_malformedInputRejected() public {
        AdapterHarness h = new AdapterHarness(PROC_TG, SIZE_LE, 32, GAS_LIMIT);
        assertTrue(h.decide(hex"f4010000" /* 500, cap 0 */) == false);
        vm.expectRevert(abi.encodeWithSelector(TapeOutDecisionAdapter.BadInputLength.selector, 0, 4));
        h.decide(hex"");
        vm.expectRevert(abi.encodeWithSelector(TapeOutDecisionAdapter.BadInputLength.selector, 5, 4));
        h.decide(hex"f401e80300");
    }

    // 4. invalid circuit id / wrong shape rejected at deploy time
    function test_04_invalidCircuitRejected() public {
        vm.expectRevert(abi.encodeWithSelector(TapeOutDecisionAdapter.InvalidCircuit.selector, 9999));
        new AdapterHarness(PROC_TG, 9999, 32, GAS_LIMIT);
        vm.expectRevert(abi.encodeWithSelector(TapeOutDecisionAdapter.InvalidCircuit.selector, 1));
        new AdapterHarness(PROC_TG, SIZE_LE, 16, GAS_LIMIT); // wrong expected width
        vm.expectRevert(TapeOutDecisionAdapter.NoProcessorCode.selector);
        new AdapterHarness(address(0x1234), SIZE_LE, 32, GAS_LIMIT);
    }

    // 5 + 6. unexpected outputs and execution failures (mock processor; fail-closed)
    function test_05_06_mockFailureModesFailClosed() public {
        MockProcessor mock = new MockProcessor();
        TapeOutGateHook h = _deployTapeHook(0x6666, address(mock), 1, GAS_LIMIT);
        PoolKey memory k = _newPool(address(h));

        MockProcessor.Mode[6] memory bad = [
            MockProcessor.Mode.BAD_VALUE, MockProcessor.Mode.TWO_BYTES, MockProcessor.Mode.RAW_32_BYTES,
            MockProcessor.Mode.REVERT, MockProcessor.Mode.BURN_GAS, MockProcessor.Mode.WRITE_STATE
        ];
        for (uint256 i = 0; i < bad.length; i++) {
            mock.setMode(bad[i]);
            (uint256 a0, uint256 a1) = _bal();
            (bool ok,,) = _swap(k, ALLOWED_IN);
            assertFalse(ok, "failure mode did not fail closed");
            (uint256 b0, uint256 b1) = _bal();
            assertEq(a0, b0);
            assertEq(a1, b1);
        }
        mock.setMode(MockProcessor.Mode.ALLOW);
        (bool okAllow,,) = _swap(k, ALLOWED_IN);
        assertTrue(okAllow, "mock ALLOW should pass");
        mock.setMode(MockProcessor.Mode.DENY);
        (bool okDeny,,) = _swap(k, ALLOWED_IN);
        assertFalse(okDeny, "mock DENY should block");
    }

    // 7. gas-limit exhaustion fails closed
    function test_07_gasExhaustionFailsClosed() public {
        TapeOutGateHook starved = _deployTapeHook(0x7777, PROC_TG, SIZE_LE, 800_000);
        // redeploy-time probe used 800k; now make a second hook whose budget is too small at swap time
        // by limiting the whole transaction's gas instead:
        PoolKey memory k = _newPool(address(starved));
        bytes memory cd = abi.encodeWithSignature(
            "swap((address,address,uint24,int24,address),(bool,int256,uint160),(bool,bool),bytes)",
            k, SwapParamsL(true, ALLOWED_IN, MIN_SQRT_PRICE + 1), TestSettingsL(false, false), bytes("")
        );
        (uint256 a0,) = _bal();
        (bool ok,) = address(swapRouter).call{gas: 400_000}(cd);
        assertFalse(ok, "swap with insufficient gas for circuit succeeded");
        (uint256 b0,) = _bal();
        assertEq(a0, b0);
    }

    // 8. unauthorized policy modification
    function test_08_noPolicyModificationPath() public {
        // TapeOut hook: no setter exists at all
        (bool ok,) = address(tapeHook).call(abi.encodeWithSignature("setCap(uint16)", uint16(60000)));
        assertFalse(ok, "tape hook accepted a setter call");
        assertEq(tapeHook.CAP_UNITS(), CAP);
        // Solidity benchmark: attacker blocked, but the owner CAN change the rule
        vm.prank(attacker);
        vm.expectRevert(ConfigurableSizeCapHook.NotOwner.selector);
        solHook.setCap(60000);
        (bool before,,) = _swap(keySol, BLOCKED_IN);
        assertFalse(before);
        vm.prank(address(this)); // deployCodeTo ran the constructor from this test contract
        solHook.setCap(60000);
        (bool afterChange,,) = _swap(keySol, BLOCKED_IN);
        assertTrue(afterChange, "owner changed the rule and the oversize swap now passes");
    }

    // 9. unauthorized hook invocation
    function test_09_onlyPoolManagerCanCallHook() public {
        TapeOutGateHook.HookSwapParams memory p = TapeOutGateHook.HookSwapParams(true, ALLOWED_IN, MIN_SQRT_PRICE + 1);
        vm.prank(attacker);
        vm.expectRevert(TapeOutGateHook.NotPoolManager.selector);
        tapeHook.beforeSwap(attacker, keyTape, p, "");
    }

    // 10. repeated deterministic execution
    function test_10_repeatedExecutionDeterministic() public {
        for (uint256 i = 0; i < 3; i++) {
            (bool okA,,) = _swap(keyTape, ALLOWED_IN);
            (bool okB,,) = _swap(keyTape, BLOCKED_IN);
            assertTrue(okA);
            assertFalse(okB);
        }
    }

    // 11. pool isolation
    function test_11_poolIsolation() public {
        (bool gated,,) = _swap(keyTape, BLOCKED_IN);
        (bool open,,) = _swap(keyNone, BLOCKED_IN);
        assertFalse(gated, "gated pool let oversize swap through");
        assertTrue(open, "hookless pool was affected by the hook");
    }

    // 6 (benchmark). gas comparison on warm pools, same swap
    function test_12_gasComparison() public {
        _swap(keyNone, ALLOWED_IN); _swap(keySol, ALLOWED_IN); _swap(keyTape, ALLOWED_IN); // warm up
        (,, uint256 gNone) = _swap(keyNone, ALLOWED_IN);
        (,, uint256 gSol) = _swap(keySol, ALLOWED_IN);
        (,, uint256 gTape) = _swap(keyTape, ALLOWED_IN);
        console2.log("swap gas, no hook        ", gNone);
        console2.log("swap gas, Solidity hook  ", gSol);
        console2.log("swap gas, TapeOut hook   ", gTape);
        console2.log("overhead Solidity vs none", gSol - gNone);
        console2.log("overhead TapeOut vs none ", gTape - gNone);

        uint256 g = gasleft();
        new ConfigurableSizeCapHook(POOL_MANAGER, CAP, UNIT);
        console2.log("deploy gas, Solidity hook", g - gasleft());
        g = gasleft();
        new TapeOutGateHook(POOL_MANAGER, PROC_TG, SIZE_LE, GAS_LIMIT, CAP, UNIT);
        console2.log("deploy gas, TapeOut hook ", g - gasleft());
        console2.log("runtime bytes, Solidity  ", address(solHook).code.length);
        console2.log("runtime bytes, TapeOut   ", address(tapeHook).code.length);
    }
}
