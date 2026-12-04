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

import {TapeOutPolicyHook} from "../src/TapeOutPolicyHook.sol";
import {PolicyInput} from "../src/PolicyInput.sol";
import {TestToken} from "./utils/TestToken.sol";
import {PolicyCircuitCompiler as C} from "./utils/PolicyCircuitCompiler.sol";

// TapeOut interfaces as used by Fundry's fork test (github.com/neromtoobad/fundry, MIT).
interface ITapeOutFactory {
    function createCPU(string calldata name, string calldata symbol, string calldata story, uint256 transistorSupply, uint256 mintPrice)
        external payable returns (address transistors, address circuits);
    function deployFee() external view returns (uint256);
    function bem() external view returns (address);
    function isCPU(address) external view returns (bool);
}
interface ITransistors {
    function mint(uint256 id, uint256 amount) external payable;
}
interface ICircuits {
    function tapeout(bytes calldata nl, uint32 nIn, uint32 nOut) external payable returns (uint256);
    function TAPEOUT_FEE() external view returns (uint256);
    function circuitInfo(uint256 id) external view returns (uint32 nIn, uint32 nOut, uint32 nState, uint32 gateCount);
    function netlist(uint256 id) external view returns (bytes memory);
    function eval(uint256 id, bytes calldata inputs) external view returns (bytes memory);
}
interface IERC20Min {
    function approve(address, uint256) external returns (bool);
    function balanceOf(address) external view returns (uint256);
}

/// Phase 4B: ONE genuinely CREATE2-deployed hook + three independently taped-out policy circuits,
/// on a pinned X Layer fork. Processor creation and tape-out run against the live TapeOut factory
/// (BEM and OKB are dealt locally; nothing is broadcast).
contract TapeOutPolicyHookTest is Test {
    address constant POOL_MANAGER = 0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32;
    ITapeOutFactory constant FACTORY = ITapeOutFactory(0x1f09DAeFA827f02CBb40967cc91b259763760761);
    address constant CREATE2_DEPLOYER = 0x4e59b44847b379578588920cA78FbF26c0B4956C; // standard deterministic deployer (code verified on X Layer)
    address constant PROC_PD = 0xfdBAb05882Fad8556e4f64f74e8532e95CcE7CAc;     // 9-output circuit, for rejection test
    uint256 constant DEFAULT_FORK_BLOCK = 77_561_888;

    uint160 constant SQRT_PRICE_1_1 = 79228162514264337593543950336;
    uint160 constant MIN_SQRT_PRICE = 4295128739;
    uint160 constant MAX_SQRT_PRICE = 1461446703485210103287273052203988822378723970342;
    uint256 constant UNIT = 1e15; // 0.001 token

    // policy parameters (baked INTO the circuits, not passed by the hook)
    uint256 constant K_A = 1000;                                   // pool A: size <= 1 token
    uint256 constant K_B = 1000;                                   // pool B: exact-in, token0 -> token1 only, <= 1 token
    uint256 constant K_EARLY = 100; uint256 constant T_MIN = 15; uint256 constant K_LATE = 5000; // pool C: launch guard

    struct SwapParamsL { bool zeroForOne; int256 amountSpecified; uint160 sqrtPriceLimitX96; }
    struct TestSettingsL { bool takeClaims; bool settleUsingBurn; }
    struct LiqParamsL { int24 tickLower; int24 tickUpper; int256 liquidityDelta; bytes32 salt; }

    IPoolManager manager = IPoolManager(POOL_MANAGER);
    PoolSwapTest swapRouter;
    PoolModifyLiquidityTest liqRouter;
    TestToken t0;
    TestToken t1;
    TapeOutPolicyHook hook;
    bytes32 hookSalt;
    address transistors;
    address cpu;
    uint256 idA; uint256 idB; uint256 idC;
    bytes nlA; bytes nlB; bytes nlC;
    PoolKey keyA; PoolKey keyB; PoolKey keyC;

    function onERC1155Received(address, address, uint256, uint256, bytes calldata) external pure returns (bytes4) {
        return this.onERC1155Received.selector;
    }
    function onERC1155BatchReceived(address, address, uint256[] calldata, uint256[] calldata, bytes calldata) external pure returns (bytes4) {
        return this.onERC1155BatchReceived.selector;
    }
    function onERC721Received(address, address, uint256, bytes calldata) external pure returns (bytes4) {
        return this.onERC721Received.selector;
    }

    function setUp() public {
        vm.createSelectFork(vm.rpcUrl("xlayer"), vm.envOr("FORK_BLOCK", DEFAULT_FORK_BLOCK));
        swapRouter = new PoolSwapTest(manager);
        liqRouter = new PoolModifyLiquidityTest(manager);
        _tokens();

        // 1) real CREATE2 deployment through the deterministic deployer, at a mined address
        (hook, hookSalt) = _mineAndDeployHook();

        // 2) our own TapeOut processor + three compiled policy circuits
        _createProcessor();
        uint32 nIn;
        (nlA, nIn) = C.sizeLe(K_A);                       idA = _tapeout(nlA, nIn);
        (nlB, nIn) = C.sizeLeExactInDir(K_B, true);       idB = _tapeout(nlB, nIn);
        (nlC, nIn) = C.launchGuard(K_EARLY, T_MIN, K_LATE); idC = _tapeout(nlC, nIn);

        // 3) three pools, ONE hook, each bound to a different circuit
        keyA = _boundPool(3000, idA);
        keyB = _boundPool(500, idB);
        keyC = _boundPool(10000, idC);
    }

    // ====================================================================== helpers
    function _tokens() internal {
        TestToken a = new TestToken();
        TestToken b = new TestToken();
        (t0, t1) = address(a) < address(b) ? (a, b) : (b, a);
        t0.mint(address(this), 1_000_000e18);
        t1.mint(address(this), 1_000_000e18);
        t0.approve(address(swapRouter), type(uint256).max);
        t1.approve(address(swapRouter), type(uint256).max);
        t0.approve(address(liqRouter), type(uint256).max);
        t1.approve(address(liqRouter), type(uint256).max);
    }

    function _initCode() internal pure returns (bytes memory) {
        return abi.encodePacked(type(TapeOutPolicyHook).creationCode, abi.encode(POOL_MANAGER, address(FACTORY)));
    }

    function _flags() internal pure returns (uint160) {
        return uint160(Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_SWAP_FLAG);
    }

    function _mineAndDeployHook() internal returns (TapeOutPolicyHook h, bytes32 salt) {
        bytes32 initHash = keccak256(_initCode());
        address predicted;
        for (uint256 s = 0; s < 1_000_000; s++) {
            predicted = address(uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), CREATE2_DEPLOYER, bytes32(s), initHash)))));
            // (no per-candidate EXTCODESIZE: on a fork every lookup would be an RPC round trip)
            if ((uint160(predicted) & Hooks.ALL_HOOK_MASK) == _flags()) {
                salt = bytes32(s);
                break;
            }
        }
        require((uint160(predicted) & Hooks.ALL_HOOK_MASK) == _flags(), "no salt found");
        require(predicted.code.length == 0, "address already occupied");
        (bool ok, bytes memory ret) = CREATE2_DEPLOYER.call(abi.encodePacked(salt, _initCode()));
        require(ok && ret.length == 20, "CREATE2 deployment failed");
        address deployed = address(bytes20(ret));
        require(deployed == predicted, "deployed address != predicted");
        h = TapeOutPolicyHook(deployed);
    }

    function _createProcessor() internal {
        address bem = FACTORY.bem();
        deal(bem, address(this), 100e8);
        vm.deal(address(this), 10 ether);
        IERC20Min(bem).approve(address(FACTORY), type(uint256).max);
        (transistors, cpu) = FACTORY.createCPU("PolicyGates", "PGATE", "phase4b test", 1_000_000, 1e4);
        IERC20Min(bem).approve(transistors, type(uint256).max);
    }

    function _tapeout(bytes memory nl, uint32 nIn) internal returns (uint256 id) {
        require(nl.length % 7 == 0, "netlist length");
        ITransistors(transistors).mint(0, nl.length / 7);
        id = ICircuits(cpu).tapeout{value: ICircuits(cpu).TAPEOUT_FEE()}(nl, nIn, 1);
    }

    function _key(uint24 fee) internal view returns (PoolKey memory) {
        int24 spacing = fee == 500 ? int24(10) : fee == 3000 ? int24(60) : int24(200);
        return PoolKey(Currency.wrap(address(t0)), Currency.wrap(address(t1)), fee, spacing, IHooks(address(hook)));
    }

    function _boundPool(uint24 fee, uint256 circuitId) internal returns (PoolKey memory key) {
        key = _key(fee);
        _bindAndAddLiquidity(key, circuitId, UNIT, UNIT);
    }

    function _bindAndAddLiquidity(PoolKey memory key, uint256 circuitId, uint256 u0, uint256 u1) internal {
        hook.bindAndInitialize(key, SQRT_PRICE_1_1, cpu, circuitId, u0, u1);
        int24 spacing = key.tickSpacing;
        int24 maxTick = (887272 / spacing) * spacing;
        bytes memory cd = abi.encodeWithSignature(
            "modifyLiquidity((address,address,uint24,int24,address),(int24,int24,int256,bytes32),bytes)",
            key, LiqParamsL(-maxTick, maxTick, 100e18, bytes32(0)), bytes("")
        );
        (bool ok, bytes memory ret) = address(liqRouter).call(cd);
        if (!ok) { console2.logBytes(ret); revert("add liquidity failed"); }
    }

    function _swap(PoolKey memory key, bool zeroForOne, int256 amountSpecified) internal returns (bool ok, bytes memory ret, uint256 gasUsed) {
        bytes memory cd = abi.encodeWithSignature(
            "swap((address,address,uint24,int24,address),(bool,int256,uint160),(bool,bool),bytes)",
            key, SwapParamsL(zeroForOne, amountSpecified, zeroForOne ? MIN_SQRT_PRICE + 1 : MAX_SQRT_PRICE - 1),
            TestSettingsL(false, false), bytes("")
        );
        uint256 g = gasleft();
        (ok, ret) = address(swapRouter).call(cd);
        gasUsed = g - gasleft();
    }

    function _evalOnChain(uint256 id, bytes memory input) internal view returns (bool) {
        bytes memory out = ICircuits(cpu).eval(id, input);
        require(out.length == 1, "output length");
        return out[0] == 0x01;
    }

    // ====================================================================== deployment
    function test_01_create2DeploymentIsReal() public view {
        bytes32 initHash = keccak256(_initCode());
        address predicted = address(uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), CREATE2_DEPLOYER, hookSalt, initHash)))));
        assertEq(address(hook), predicted, "address not deterministic");
        assertEq(uint160(address(hook)) & Hooks.ALL_HOOK_MASK, _flags(), "permission bits");
        assertGt(address(hook).code.length, 0);
        assertEq(hook.POOL_MANAGER(), POOL_MANAGER);
        assertEq(hook.TAPEOUT_FACTORY(), address(FACTORY));
        assertEq(TapeOutPolicyHook.beforeSwap.selector, IHooks.beforeSwap.selector);
        assertEq(TapeOutPolicyHook.beforeInitialize.selector, IHooks.beforeInitialize.selector);
        console2.log("mined salt", uint256(hookSalt));
        console2.log("hook address", address(hook));
        console2.log("hook runtime bytes", address(hook).code.length);
    }

    // ====================================================================== circuit creation
    function test_02_circuitsPublishedAndReproducible() public view {
        assertTrue(FACTORY.isCPU(cpu), "our processor is not recognised by the factory");
        uint256[3] memory ids = [idA, idB, idC];
        bytes[3] memory nls;
        nls[0] = nlA;
        nls[1] = nlB;
        nls[2] = nlC;
        uint32[3] memory ins = [uint32(16), uint32(18), uint32(34)];
        for (uint256 i = 0; i < 3; i++) {
            (uint32 nIn, uint32 nOut, uint32 nState, uint32 gates) = ICircuits(cpu).circuitInfo(ids[i]);
            assertEq(nIn, ins[i]);
            assertEq(nOut, 1);
            assertEq(nState, 0);
            assertEq(gates, nls[i].length / 7);
            // reproducible verification: recompiling the template yields the exact on-chain netlist
            assertEq(keccak256(ICircuits(cpu).netlist(ids[i])), keccak256(nls[i]), "on-chain netlist != compiled template");
            assertEq(hook.policyOf(hook.poolIdOf(i == 0 ? keyA : i == 1 ? keyB : keyC)).netlistHash, keccak256(nls[i]));
            console2.log("circuit id / inputs / gates", ids[i], nIn, gates);
        }
    }

    function test_03_sizeLeExhaustive() public view {
        for (uint256 x = 0; x < 65_536; x++) {
            bool got = _evalOnChain(idA, PolicyInput.encode(x, false, false, 0, 2));
            if (got != C.refSizeLe(x, K_A)) revert("sizeLe mismatch");
        }
    }

    function testFuzz_04_exactInDirEquivalence(uint16 size, bool zf, bool exin) public view {
        bool got = _evalOnChain(idB, PolicyInput.encode(size, zf, exin, 0, 3));
        assertEq(got, C.refSizeLeExactInDir(size, zf, exin, K_B, true));
    }

    function testFuzz_05_launchGuardEquivalence(uint16 size, uint16 mins, bool zf, bool exin) public view {
        bool got = _evalOnChain(idC, PolicyInput.encode(size, zf, exin, mins, 5));
        assertEq(got, C.refLaunchGuard(size, mins, K_EARLY, T_MIN, K_LATE));
    }

    function test_06_launchGuardBoundaries() public view {
        uint16[6] memory sizes = [uint16(0), 100, 101, 5000, 5001, 65535];
        uint16[5] memory mins = [uint16(0), 14, 15, 16, 65535];
        for (uint256 i = 0; i < sizes.length; i++) {
            for (uint256 j = 0; j < mins.length; j++) {
                bool got = _evalOnChain(idC, PolicyInput.encode(sizes[i], true, true, mins[j], 5));
                assertEq(got, C.refLaunchGuard(sizes[i], mins[j], K_EARLY, T_MIN, K_LATE));
            }
        }
    }

    // ====================================================================== real swaps, one hook, three policies
    function test_07_poolA_sizeCap() public {
        (uint256 a0, uint256 a1) = (t0.balanceOf(address(this)), t1.balanceOf(address(this)));
        (bool ok,,) = _swap(keyA, true, -0.5e18);
        assertTrue(ok, "0.5 token should pass");
        assertEq(a0 - t0.balanceOf(address(this)), 0.5e18);
        assertGt(t1.balanceOf(address(this)), a1);
        (uint256 b0, uint256 b1) = (t0.balanceOf(address(this)), t1.balanceOf(address(this)));
        (bool ok2, bytes memory ret,) = _swap(keyA, true, -2e18);
        assertFalse(ok2, "2 tokens should be blocked");
        assertTrue(_has(ret, TapeOutPolicyHook.SwapRejectedByPolicy.selector));
        assertEq(t0.balanceOf(address(this)), b0);
        assertEq(t1.balanceOf(address(this)), b1);
    }

    function test_08_poolB_directionAndExactInput() public {
        (bool sellOk,,) = _swap(keyB, true, -0.5e18);   // token0 -> token1, exact in
        (bool buyOk,,) = _swap(keyB, false, -0.5e18);   // token1 -> token0
        (bool exOutOk,,) = _swap(keyB, true, 0.5e18);   // exact output
        assertTrue(sellOk);
        assertFalse(buyOk, "wrong direction must be blocked");
        assertFalse(exOutOk, "exact-output must be blocked");
    }

    function test_09_poolC_launchGuardOverTime() public {
        (bool tiny,,) = _swap(keyC, true, -0.05e18);    // 50 units at t0
        (bool early,,) = _swap(keyC, true, -0.5e18);    // 500 units at t0
        assertTrue(tiny);
        assertFalse(early, "large swap during launch window must be blocked");
        vm.warp(block.timestamp + 16 minutes);
        (bool later,,) = _swap(keyC, true, -0.5e18);
        (bool huge,,) = _swap(keyC, true, -6e18);       // 6000 units > late cap
        assertTrue(later, "after the window the late cap applies");
        assertFalse(huge);
    }

    function test_10_samePolicyHookIsolatedPerPool() public {
        // the same 0.5-token one-for-zero swap: allowed in A, blocked in B, allowed in C after window
        (bool a,,) = _swap(keyA, false, -0.5e18);
        (bool b,,) = _swap(keyB, false, -0.5e18);
        assertTrue(a);
        assertFalse(b);
    }

    // ====================================================================== binding security
    function test_11_bindingSecurity() public {
        PoolKey memory k = _key(100);
        k.tickSpacing = 1;
        // non-TapeOut processor rejected
        vm.expectRevert(TapeOutPolicyHook.NotTapeOutProcessor.selector);
        hook.bindAndInitialize(k, SQRT_PRICE_1_1, address(swapRouter), idA, UNIT, UNIT);
        // multi-output circuit rejected (ProofDrop circuit 1 has 9 outputs)
        vm.expectRevert(TapeOutPolicyHook.UnsupportedCircuit.selector);
        hook.bindAndInitialize(k, SQRT_PRICE_1_1, PROC_PD, 1, UNIT, UNIT);
        // zero units rejected
        vm.expectRevert(TapeOutPolicyHook.BadUnit.selector);
        hook.bindAndInitialize(k, SQRT_PRICE_1_1, cpu, idA, 0, UNIT);
        // key naming another hook rejected
        PoolKey memory other = PoolKey(k.currency0, k.currency1, k.fee, k.tickSpacing, IHooks(address(0x1234)));
        vm.expectRevert(TapeOutPolicyHook.WrongHook.selector);
        hook.bindAndInitialize(other, SQRT_PRICE_1_1, cpu, idA, UNIT, UNIT);
        // bind once; nobody can rebind
        hook.bindAndInitialize(k, SQRT_PRICE_1_1, cpu, idA, UNIT, UNIT);
        vm.expectRevert(TapeOutPolicyHook.AlreadyBound.selector);
        hook.bindAndInitialize(k, SQRT_PRICE_1_1, cpu, idB, UNIT, UNIT);
        // a pool that was never bound cannot be created with this hook by anyone
        PoolKey memory unbound = _key(100);
        unbound.tickSpacing = 2;
        vm.expectRevert();
        manager.initialize(unbound, SQRT_PRICE_1_1);
    }

    function test_12_onlyPoolManagerAndNoSetters() public {
        vm.expectRevert(TapeOutPolicyHook.NotPoolManager.selector);
        hook.beforeSwap(address(this), keyA, TapeOutPolicyHook.HookSwapParams(true, -1, 0), "");
        vm.expectRevert(TapeOutPolicyHook.InitializeOnlyThroughHook.selector);
        hook.beforeInitialize(address(this), keyA, SQRT_PRICE_1_1);
        (bool ok,) = address(hook).call(abi.encodeWithSignature("setPolicy(bytes32,uint256)", bytes32(0), 1));
        assertFalse(ok);
        (ok,) = address(hook).call(abi.encodeWithSignature("bindPolicy((address,address,uint24,int24,address),address,uint256,uint256,uint256)", keyA, cpu, idA, UNIT, UNIT));
        assertFalse(ok, "two-step bindPolicy must no longer exist");
    }

    // ====================================================================== Phase 5 regressions
    /// Phase 4B front-run: an attacker could bind a key first, or initialize a pool before its policy existed.
    /// Now: direct initialization by anyone (attacker, or even the PoolManager-facing path) is rejected.
    function test_15_frontRun_directInitializeAlwaysRejected() public {
        PoolKey memory k = _key(100);
        k.tickSpacing = 3;
        vm.prank(address(0xBAD));
        vm.expectRevert(); // Hooks wraps InitializeOnlyThroughHook in WrappedError
        manager.initialize(k, SQRT_PRICE_1_1);
        // the legitimate creator is unaffected and becomes the recorded creator
        address creator = address(0xC0FFEE);
        vm.prank(creator);
        hook.bindAndInitialize(k, SQRT_PRICE_1_1, cpu, idC, UNIT, UNIT);
        TapeOutPolicyHook.Policy memory p = hook.policyOf(hook.poolIdOf(k));
        assertEq(p.creator, creator);
        assertEq(p.initTime, uint64(block.timestamp));
        // after creation nobody can re-initialize or rebind it
        vm.prank(address(0xBAD));
        vm.expectRevert();
        manager.initialize(k, SQRT_PRICE_1_1);
        vm.prank(address(0xBAD));
        vm.expectRevert(TapeOutPolicyHook.AlreadyBound.selector);
        hook.bindAndInitialize(k, SQRT_PRICE_1_1, cpu, idA, UNIT, UNIT);
    }

    /// Even the PoolManager calling beforeInitialize (any non-hook initializer) is rejected.
    function test_16_beforeInitializeRejectsPoolManagerToo() public {
        vm.prank(POOL_MANAGER);
        vm.expectRevert(TapeOutPolicyHook.InitializeOnlyThroughHook.selector);
        hook.beforeInitialize(address(0xBAD), keyA, SQRT_PRICE_1_1);
    }

    /// Binding and initialization are atomic: if PoolManager.initialize fails, no policy is stored.
    function test_17_bindIsAtomic() public {
        PoolKey memory k = _key(100);
        k.tickSpacing = 4;
        bytes32 id = hook.poolIdOf(k);
        vm.expectRevert(); // sqrtPrice 0 is invalid in PoolManager
        hook.bindAndInitialize(k, 0, cpu, idA, UNIT, UNIT);
        assertEq(hook.policyOf(id).creator, address(0), "binding survived a failed initialize");
        // currencies out of order: also atomic
        PoolKey memory bad = PoolKey(k.currency1, k.currency0, k.fee, k.tickSpacing, k.hooks);
        vm.expectRevert();
        hook.bindAndInitialize(bad, SQRT_PRICE_1_1, cpu, idA, UNIT, UNIT);
        assertEq(hook.policyOf(hook.poolIdOf(bad)).creator, address(0));
    }

    function test_18_policyBoundEvent() public {
        PoolKey memory k = _key(100);
        k.tickSpacing = 5;
        bytes32 id = hook.poolIdOf(k);
        vm.expectEmit(address(hook));
        emit TapeOutPolicyHook.PolicyBound(id, address(this), cpu, idA, UNIT, 2 * UNIT, keccak256(nlA), uint64(block.timestamp));
        hook.bindAndInitialize(k, SQRT_PRICE_1_1, cpu, idA, UNIT, 2 * UNIT);
    }

    /// Exact-output measures the OUTPUT (specified) token, in that token's own unit.
    function test_19_perTokenUnitsAndExactOutput() public {
        PoolKey memory k = _key(100);
        k.tickSpacing = 6;
        // cap 1000 units; token0 unit 0.001, token1 unit 0.01 (as if token1 had different decimals)
        _bindAndAddLiquidity(k, idA, UNIT, 10 * UNIT);
        (bool exOut,,) = _swap(k, true, 5e18);   // exact OUTPUT of 5 token1 = 500 token1-units: allowed
        (bool exIn,,) = _swap(k, true, -5e18);   // exact INPUT of 5 token0 = 5000 token0-units: rejected
        (bool exIn1,,) = _swap(k, false, -5e18); // exact INPUT of 5 token1 = 500 token1-units: allowed
        assertTrue(exOut, "exact-output must be measured in token1 units");
        assertFalse(exIn, "token0 cap must apply to token0 input");
        assertTrue(exIn1);
    }

    /// Sub-unit amounts round UP (cap + 1 wei is rejected), on a real pool.
    function test_20_capBoundaryOnRealPool() public {
        (bool atCap,,) = _swap(keyA, true, -int256(K_A * UNIT));
        (bool overByOneWei,,) = _swap(keyA, true, -int256(K_A * UNIT + 1));
        assertTrue(atCap);
        assertFalse(overByOneWei);
    }

    // ====================================================================== gas and cost
    function test_13_gas() public {
        _swap(keyA, true, -0.5e18); // warm
        (,, uint256 g) = _swap(keyA, true, -0.5e18);
        (,,, uint32 gates) = ICircuits(cpu).circuitInfo(idA);
        console2.log("policy-hook swap gas (pool A)", g);
        console2.log("pool A circuit gates", gates);
    }

    function test_14_publicationCosts() public {
        address bem = FACTORY.bem();
        uint256 bem0 = IERC20Min(bem).balanceOf(address(this));
        (address tr2, address cpu2) = FACTORY.createCPU("CostProbe", "CPRB", "cost", 1_000_000, 1e4);
        uint256 bem1 = IERC20Min(bem).balanceOf(address(this));
        IERC20Min(bem).approve(tr2, type(uint256).max);
        (bytes memory nl, uint32 nIn) = C.sizeLe(K_A);
        uint256 gates = nl.length / 7;
        ITransistors(tr2).mint(0, gates);
        uint256 bem2 = IERC20Min(bem).balanceOf(address(this));
        uint256 fee = ICircuits(cpu2).TAPEOUT_FEE();
        uint256 okb0 = address(this).balance;
        ICircuits(cpu2).tapeout{value: fee}(nl, nIn, 1);
        console2.log("BEM (1e-8 units) for createCPU      ", bem0 - bem1);
        console2.log("BEM (1e-8 units) for minting gates  ", bem1 - bem2, gates);
        console2.log("OKB wei for tapeout                 ", okb0 - address(this).balance);
    }

    function _has(bytes memory hay, bytes4 sel) internal pure returns (bool) {
        if (hay.length < 4) return false;
        for (uint256 i = 0; i <= hay.length - 4; i++) {
            if (hay[i] == sel[0] && hay[i + 1] == sel[1] && hay[i + 2] == sel[2] && hay[i + 3] == sel[3]) return true;
        }
        return false;
    }
}
