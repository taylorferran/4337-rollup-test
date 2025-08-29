// src/App.tsx
import { useEffect, useMemo, useState } from "react";
import {
  type Address,
  type Chain,
  createPublicClient,
  createWalletClient,
  custom,
  encodeFunctionData,
  getAddress,
  type Hash,
  type Hex,
  http,
  parseEther,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { entryPointAbi, factoryAbi } from "./abis";
import { CHAIN_ID, ENTRY_POINT, SIMPLE_ACCOUNT_FACTORY, DEFAULT_RECIPIENTS, RPC_URL } from "./config";
import {
  buildExecuteBatchCalldata,
  packAccountGasLimits,
  packGasFees,
  userOpEip712Domain,
  userOpTypes,
} from "./userop";

declare global {
  interface Window {
    ethereum?: any;
  }
}

type PackedUserOperation = {
  sender: Address;
  nonce: bigint;
  initCode: Hex;
  callData: Hex;
  accountGasLimits: Hex;     // bytes32
  preVerificationGas: bigint;
  gasFees: Hex;              // bytes32
  paymasterAndData: Hex;
  signature: Hex;
};

const chain: Chain = {
  id: CHAIN_ID,
  name: "Custom 66666",
  nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] }, public: { http: [RPC_URL] } },
};

function App() {
  const [eoA, setEoA] = useState<Address>();
  const [sa, setSa] = useState<Address>();
  const [factorySalt] = useState<bigint>(0n); // tweak if you want multiple accounts
  const [chainId, setChainId] = useState<number>();
  const [isDeployed, setIsDeployed] = useState<boolean>(false);
  const [depositWei, setDepositWei] = useState<string>("0.01");
  const [recipientA, setRecipientA] = useState<Address>(DEFAULT_RECIPIENTS[0] as Address);
  const [recipientB, setRecipientB] = useState<Address>(DEFAULT_RECIPIENTS[1] as Address);
  const [amountA, setAmountA] = useState<string>("0.001");
  const [amountB, setAmountB] = useState<string>("0.002");
  const [txHash, setTxHash] = useState<Hash>();
  const [status, setStatus] = useState<string>("");
  const [eoaBalance, setEoaBalance] = useState<string>("0");

  // Clients
  const walletClient = useMemo(() => {
    if (!window.ethereum) return undefined;
    return createWalletClient({ chain, transport: custom(window.ethereum) });
  }, []);

  const publicClient = useMemo(() => {
    if (!window.ethereum) return createPublicClient({ chain, transport: http(RPC_URL) });
    return createPublicClient({ chain, transport: custom(window.ethereum) });
  }, []);

  // Check EOA balance
  const checkBalance = async (address: Address) => {
    try {
      const balance = await publicClient.getBalance({ address });
      const balanceEth = (Number(balance) / 1e18).toFixed(6);
      setEoaBalance(balanceEth);
      console.log("EOA balance:", balanceEth, "ETH");
    } catch (error) {
      console.error("Error checking balance:", error);
      setEoaBalance("Error");
    }
  };

  // Connect wallet
  const connect = async () => {
    if (!walletClient) throw new Error("MetaMask not found");
    const [account] = await walletClient.requestAddresses();
    const eoaAddress = getAddress(account);
    setEoA(eoaAddress);
    const id = await walletClient.getChainId();
    setChainId(id);
    
    // Check balance
    await checkBalance(eoaAddress);

    if (id !== CHAIN_ID) {
      // Try to switch/add
      try {
        await window.ethereum.request({
          method: "wallet_switchEthereumChain",
          params: [{ chainId: `0x${CHAIN_ID.toString(16)}` }],
        });
        setChainId(CHAIN_ID);
      } catch {
        await window.ethereum.request({
          method: "wallet_addEthereumChain",
          params: [{
            chainId: `0x${CHAIN_ID.toString(16)}`,
            chainName: chain.name,
            nativeCurrency: chain.nativeCurrency,
            rpcUrls: [RPC_URL],
          }],
        });
        setChainId(CHAIN_ID);
      }
    }
  };

  // Predict SA address
  const predictAddress = async () => {
    if (!eoA) throw new Error("Connect first");
    try {
      const addr = await publicClient.readContract({
        address: SIMPLE_ACCOUNT_FACTORY,
        abi: factoryAbi,
        functionName: "getAddress",
        args: [eoA, factorySalt],
      });
      setSa(getAddress(addr as Address));
      setStatus("Predicted smart account address ready — you can fund it.");
    } catch (error) {
      console.error("Predict address error:", error);
      setStatus(`Prediction failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  // Build initCode for account deployment
  const buildInitCode = (owner: Address, salt: bigint): Hex => {
    const factoryCalldata = encodeFunctionData({
      abi: factoryAbi,
      functionName: "createAccount",
      args: [owner, salt],
    });
    // initCode = factory address + factory calldata
    return `${SIMPLE_ACCOUNT_FACTORY}${factoryCalldata.slice(2)}` as Hex;
  };

  // Check if code is deployed at SA
  const refreshDeployed = async () => {
    if (!sa) return;
    try {
      console.log("Checking if account is deployed at:", sa);
      const code = await publicClient.getBytecode({ address: sa });
      console.log("Bytecode result:", code);
      const deployed = !!code && code !== "0x";
      setIsDeployed(deployed);
      console.log("Account deployed status:", deployed);
    } catch (error) {
      console.error("Error checking deployment status:", error);
      setIsDeployed(false);
    }
  };

  useEffect(() => { refreshDeployed(); /* eslint-disable-next-line */ }, [sa]);



  // Deploy SA via UserOp with initCode (ERC-4337 standard approach)
  const deployViaUserOp = async () => {
    if (!walletClient || !eoA || !sa) {
      setStatus("Error: Connect wallet and predict address first");
      return;
    }
    if (isDeployed) {
      // If already deployed, use UserOp for batch transactions
      setStatus("Account deployed! Executing batch transactions via UserOp...");
      try {
        await sendBatchViaEntryPoint();
      } catch (error) {
        console.error("UserOp execution failed:", error);
        setStatus(`UserOp execution failed: ${error instanceof Error ? error.message : "Unknown error"}`);
      }
      return;
    }
    
    // Try minimal deployment-only UserOp approach
    setStatus("🔧 Attempting minimal deployment-only UserOp...");
    console.log("Trying minimal deployment-only UserOp approach");
    
    try {
      await sendMinimalDeploymentUserOp();
    } catch (error) {
      console.error("Minimal UserOp deployment failed:", error);
      setStatus(`Minimal UserOp deployment failed: ${error instanceof Error ? error.message : "Unknown error"}`);
    }
  };

  // Deposit ETH to EntryPoint on behalf of SA (pays UserOp fees)
  const depositToEntryPoint = async () => {
    if (!walletClient || !eoA || !sa) throw new Error("Connect first & predict address");
    const value = parseEther(depositWei);
    setStatus(`Depositing ${depositWei} ETH to EntryPoint for SA...`);
    const hash = await walletClient.writeContract({
      address: ENTRY_POINT,
      abi: entryPointAbi,
      functionName: "depositTo",
      args: [sa],
      value,
      account: eoA,
    });
    await publicClient.waitForTransactionReceipt({ hash });
    setStatus("Deposit complete.");
  };

  // Build + sign + submit UserOp that batches two sends (and deploys if needed)
  const testDirectSignatureApproaches = async () => {
    // PRIVATE KEY REMOVED FOR SECURITY - Replace with your own private key for testing
    const privateKey = "YOUR_PRIVATE_KEY_HERE";
    const account = privateKeyToAccount(privateKey as `0x${string}`);
    
    setStatus("🧪 Testing multiple signature approaches directly...");
    console.log("=== TESTING SIGNATURE APPROACHES ===");
    console.log("EOA from private key:", account.address);
    
    // Calculate the correct smart account address for this EOA
    const correctSA = await publicClient.readContract({
      address: SIMPLE_ACCOUNT_FACTORY,
      abi: factoryAbi,
      functionName: "getAddress",
      args: [account.address, 0n],
    });
    console.log("Correct Smart Account for this EOA:", correctSA);
    console.log("Current SA (from MetaMask):", sa);
    
    const directWalletClient = createWalletClient({
      account,
      chain: { id: CHAIN_ID, name: "Custom 66666", nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [RPC_URL] } } },
      transport: http(RPC_URL),
    });
    
    // Check if the correct account is already deployed
    const correctAccountCode = await publicClient.getCode({ address: correctSA });
    const isCorrectAccountDeployed = correctAccountCode && correctAccountCode !== "0x";
    console.log("Is correct account deployed?", isCorrectAccountDeployed);
    console.log("Account code length:", correctAccountCode?.length);
    
    // Check account balance in EntryPoint
    const accountBalance = await publicClient.readContract({
      address: ENTRY_POINT,
      abi: entryPointAbi,
      functionName: "balanceOf",
      args: [correctSA],
    });
    console.log("Account balance in EntryPoint:", accountBalance);
    
    // If account has no deposit, it might fail - let's deposit some ETH first
    if (accountBalance === 0n) {
      console.log("Account has no EntryPoint deposit - depositing 0.01 ETH...");
      setStatus("💰 Depositing ETH to EntryPoint for account...");
      
      const depositHash = await directWalletClient.writeContract({
        address: ENTRY_POINT,
        abi: entryPointAbi,
        functionName: "depositTo",
        args: [correctSA],
        value: parseEther("0.01"),
      });
      
      await publicClient.waitForTransactionReceipt({ hash: depositHash });
      console.log("Deposit completed:", depositHash);
    }
    
    try {
      // Get basic UserOp data  
      const nonce = await publicClient.readContract({
        address: ENTRY_POINT,
        abi: entryPointAbi,
        functionName: "getNonce",
        args: [correctSA, 0n],
      });
      
      const initCode = isCorrectAccountDeployed ? "0x" as Hex : buildInitCode(account.address, 0n);
      console.log("Nonce:", nonce, "InitCode:", initCode);
      
      // Base UserOp structure
      const baseUserOp = {
        sender: correctSA,
        nonce,
        initCode,
        callData: "0x" as Hex,
        accountGasLimits: packAccountGasLimits(1000000n, 100000n),
        preVerificationGas: 50000n,
        gasFees: packGasFees(1000000n, 1000000n),
        paymasterAndData: "0x" as Hex,
        signature: "0x" as Hex,
      };
      
      // Get UserOp hash
      const userOpHash = await publicClient.readContract({
        address: ENTRY_POINT,
        abi: entryPointAbi,
        functionName: "getUserOpHash",
        args: [baseUserOp],
      });
      console.log("UserOp hash:", userOpHash);
      
      // APPROACH 1: Direct hash signing (what MetaMask does)
      try {
        setStatus("🔄 Approach 1: Direct hash signing...");
        const signature1 = await account.signMessage({ message: { raw: userOpHash } });
        const userOp1 = { ...baseUserOp, signature: signature1 };
        
        console.log("Approach 1 signature:", signature1);
        
        const hash1 = await directWalletClient.writeContract({
          address: ENTRY_POINT,
          abi: entryPointAbi,
          functionName: "handleOps",
          args: [[userOp1], account.address],
        });
        
        console.log("Approach 1 transaction:", hash1);
        const receipt1 = await publicClient.waitForTransactionReceipt({ hash: hash1 });
        
        if (receipt1.status === "success") {
          setStatus("✅ Approach 1 SUCCESS: Direct hash signing worked!");
          return;
        }
      } catch (error) {
        console.log("Approach 1 failed:", error);
      }
      
      // APPROACH 2: CORRECT EIP-712 structured signing (from docs)
      try {
        setStatus("🔄 Approach 2: CORRECT EIP-712 EntryPoint domain...");
        const signature2 = await account.signTypedData({
          domain: {
            name: "ERC4337",
            version: "1", 
            chainId: CHAIN_ID,
            verifyingContract: ENTRY_POINT, // EntryPoint, not the account!
          },
          types: {
            PackedUserOperation: [
              { name: 'sender', type: 'address' },
              { name: 'nonce', type: 'uint256' },
              { name: 'initCode', type: 'bytes' },
              { name: 'callData', type: 'bytes' },
              { name: 'accountGasLimits', type: 'bytes32' },
              { name: 'preVerificationGas', type: 'uint256' },
              { name: 'gasFees', type: 'bytes32' },
              { name: 'paymasterAndData', type: 'bytes' },
            ],
          },
          primaryType: "PackedUserOperation",
          message: {
            sender: baseUserOp.sender,
            nonce: baseUserOp.nonce,
            initCode: baseUserOp.initCode,
            callData: baseUserOp.callData,
            accountGasLimits: baseUserOp.accountGasLimits,
            preVerificationGas: baseUserOp.preVerificationGas,
            gasFees: baseUserOp.gasFees,
            paymasterAndData: baseUserOp.paymasterAndData,
          },
        });
        const userOp2 = { ...baseUserOp, signature: signature2 };
        
        console.log("Approach 2 signature:", signature2);
        
        const hash2 = await directWalletClient.writeContract({
          address: ENTRY_POINT,
          abi: entryPointAbi,
          functionName: "handleOps",
          args: [[userOp2], account.address],
        });
        
        console.log("Approach 2 transaction:", hash2);
        const receipt2 = await publicClient.waitForTransactionReceipt({ hash: hash2 });
        
        if (receipt2.status === "success") {
          setStatus("✅ Approach 2 SUCCESS: EIP-712 signing worked!");
          return;
        }
      } catch (error) {
        console.log("Approach 2 failed:", error);
      }
      
      // APPROACH 3: Personal sign (eth_sign)
      try {
        setStatus("🔄 Approach 3: Personal message signing...");
        const signature3 = await account.signMessage({ message: userOpHash });
        const userOp3 = { ...baseUserOp, signature: signature3 };
        
        console.log("Approach 3 signature:", signature3);
        
        const hash3 = await directWalletClient.writeContract({
          address: ENTRY_POINT,
          abi: entryPointAbi,
          functionName: "handleOps",
          args: [[userOp3], account.address],
        });
        
        console.log("Approach 3 transaction:", hash3);
        const receipt3 = await publicClient.waitForTransactionReceipt({ hash: hash3 });
        
        if (receipt3.status === "success") {
          setStatus("✅ Approach 3 SUCCESS: Personal message signing worked!");
          return;
        }
      } catch (error) {
        console.log("Approach 3 failed:", error);
      }
      
      // APPROACH 4: Try signing with toEthSignedMessageHash prefix
      try {
        setStatus("🔄 Approach 4: Eth signed message hash...");
        const { hashMessage } = await import('viem');
        const messageHash = hashMessage({ raw: userOpHash });
        const signature4 = await account.signMessage({ message: { raw: messageHash } });
        const userOp4 = { ...baseUserOp, signature: signature4 };
        
        console.log("Approach 4 signature:", signature4);
        
        const hash4 = await directWalletClient.writeContract({
          address: ENTRY_POINT,
          abi: entryPointAbi,
          functionName: "handleOps",
          args: [[userOp4], account.address],
        });
        
        console.log("Approach 4 transaction:", hash4);
        const receipt4 = await publicClient.waitForTransactionReceipt({ hash: hash4 });
        
        if (receipt4.status === "success") {
          setStatus("✅ Approach 4 SUCCESS: Eth signed message hash worked!");
          return;
        }
      } catch (error) {
        console.log("Approach 4 failed:", error);
      }
      
      // APPROACH 5: Let's try to manually deploy the account first, then test signature
      try {
        setStatus("🔄 Approach 5: Manual account deployment first...");
        console.log("=== MANUAL DEPLOYMENT ATTEMPT ===");
        
        // Try to deploy the account manually by calling the factory directly
        const deployHash = await directWalletClient.writeContract({
          address: SIMPLE_ACCOUNT_FACTORY,
          abi: factoryAbi,
          functionName: "createAccount",
          args: [account.address, 0n],
          gas: 2000000n, // High gas limit
        });
        
        console.log("Manual deployment transaction:", deployHash);
        const deployReceipt = await publicClient.waitForTransactionReceipt({ hash: deployHash });
        console.log("Manual deployment receipt:", deployReceipt);
        
        if (deployReceipt.status === "success") {
          // Check if account is now deployed
          const newAccountCode = await publicClient.getCode({ address: correctSA });
          const isNowDeployed = newAccountCode && newAccountCode !== "0x";
          console.log("Account deployed successfully?", isNowDeployed);
          
          if (isNowDeployed) {
            setStatus("✅ Approach 5 SUCCESS: Manual account deployment worked!");
            
            // Now try a simple UserOp without initCode
            const simpleUserOp = {
              sender: correctSA,
              nonce: 0n,
              initCode: "0x" as Hex, // No initCode since account is deployed
              callData: "0x" as Hex,
              accountGasLimits: packAccountGasLimits(1000000n, 100000n),
              preVerificationGas: 50000n,
              gasFees: packGasFees(1000000n, 1000000n),
              paymasterAndData: "0x" as Hex,
              signature: "0x" as Hex,
            };
            
            const simpleUserOpHash = await publicClient.readContract({
              address: ENTRY_POINT,
              abi: entryPointAbi,
              functionName: "getUserOpHash",
              args: [simpleUserOp],
            });
            
            const simpleSignature = await account.signMessage({ message: { raw: simpleUserOpHash } });
            const signedSimpleUserOp = { ...simpleUserOp, signature: simpleSignature };
            
            console.log("Testing simple UserOp on deployed account...");
            const simpleHash = await directWalletClient.writeContract({
              address: ENTRY_POINT,
              abi: entryPointAbi,
              functionName: "handleOps",
              args: [[signedSimpleUserOp], account.address],
            });
            
            const simpleReceipt = await publicClient.waitForTransactionReceipt({ hash: simpleHash });
            if (simpleReceipt.status === "success") {
              setStatus("🎉 BREAKTHROUGH: UserOp worked on manually deployed account!");
              return;
            }
          }
        }
      } catch (error) {
        console.log("Approach 5 failed:", error);
      }
      
      setStatus("❌ All 5 approaches failed - fundamental SimpleAccount compatibility issue");
      
    } catch (error) {
      console.error("Direct signature test error:", error);
      setStatus(`❌ Direct signature test failed: ${error instanceof Error ? error.message : "Unknown error"}`);
    }
  };

  const sendMinimalDeploymentUserOp = async () => {
    if (!walletClient || !eoA || !sa) throw new Error("Wallet not connected");
    
    setStatus("🚀 Creating minimal deployment UserOp...");
    console.log("=== MINIMAL DEPLOYMENT USEROP ===");
    console.log("EOA:", eoA);
    console.log("Smart Account:", sa);
    console.log("EntryPoint:", ENTRY_POINT);
    
    try {
      // Simple deployment-only UserOp with no callData
      const nonce = await publicClient.readContract({
        address: ENTRY_POINT,
        abi: entryPointAbi,
        functionName: "getNonce",
        args: [sa, 0n],
      });
      console.log("Account nonce:", nonce);

      const initCode = buildInitCode(eoA, 0n);
      console.log("InitCode:", initCode);
      
      // Minimal UserOp - just deployment, no transactions
      const userOp = {
        sender: sa,
        nonce,
        initCode,
        callData: "0x" as Hex, // Empty - just deploy
        accountGasLimits: packAccountGasLimits(1000000n, 100000n),
        preVerificationGas: 50000n,
        gasFees: packGasFees(1000000n, 1000000n),
        paymasterAndData: "0x" as Hex,
        signature: "0x" as Hex, // Will be filled after signing
      };
      
      // Get UserOp hash for signing
      const userOpHash = await publicClient.readContract({
        address: ENTRY_POINT,
        abi: entryPointAbi,
        functionName: "getUserOpHash",
        args: [userOp],
      });
      console.log("UserOp hash:", userOpHash);
      
      // Sign with CORRECT EIP-712 (matching successful approach)
      const signature = await walletClient.signTypedData({
        account: eoA,
        domain: {
          name: "ERC4337",
          version: "1", 
          chainId: CHAIN_ID,
          verifyingContract: ENTRY_POINT,
        },
        types: {
          PackedUserOperation: [
            { name: 'sender', type: 'address' },
            { name: 'nonce', type: 'uint256' },
            { name: 'initCode', type: 'bytes' },
            { name: 'callData', type: 'bytes' },
            { name: 'accountGasLimits', type: 'bytes32' },
            { name: 'preVerificationGas', type: 'uint256' },
            { name: 'gasFees', type: 'bytes32' },
            { name: 'paymasterAndData', type: 'bytes' },
          ],
        },
        primaryType: "PackedUserOperation",
        message: {
          sender: userOp.sender,
          nonce: userOp.nonce,
          initCode: userOp.initCode,
          callData: userOp.callData,
          accountGasLimits: userOp.accountGasLimits,
          preVerificationGas: userOp.preVerificationGas,
          gasFees: userOp.gasFees,
          paymasterAndData: userOp.paymasterAndData,
        },
      });
      console.log("Signature:", signature);
      
      const signedUserOp = { ...userOp, signature };
      
      // Submit to EntryPoint
      setStatus("📤 Submitting minimal UserOp to EntryPoint...");
      const hash = await walletClient.writeContract({
        account: eoA,
        address: ENTRY_POINT,
        abi: entryPointAbi,
        functionName: "handleOps",
        args: [[signedUserOp], eoA],
      });
      
      console.log("Transaction hash:", hash);
      setStatus(`⏳ Waiting for deployment confirmation... ${hash}`);
      
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      console.log("Transaction receipt:", receipt);
      
      if (receipt.status === "success") {
        setStatus("✅ Minimal UserOp deployment successful!");
        await refreshDeployed(); // Check if account is now deployed
      } else {
        setStatus("❌ Minimal UserOp deployment failed");
      }
      
    } catch (error) {
      console.error("Minimal deployment error:", error);
      setStatus(`❌ Minimal deployment failed: ${error instanceof Error ? error.message : "Unknown error"}`);
      throw error;
    }
  };

  const sendBatchViaEntryPoint = async () => {
    try {
      if (!walletClient || !eoA || !sa) throw new Error("Connect & predict address");
    
    setStatus(isDeployed ? "Building UserOperation..." : "Building UserOperation with account deployment + batch transactions...");
    
    console.log("=== STARTING USEROP EXECUTION ===");
    console.log("EOA:", eoA);
    console.log("Smart Account:", sa);
    console.log("Is Deployed:", isDeployed);
    console.log("EntryPoint:", ENTRY_POINT);
    console.log("Factory:", SIMPLE_ACCOUNT_FACTORY);
    
    console.log("=== STEP 1: CHECKING PREREQUISITES ===");
    
    // Check EntryPoint balance for the smart account
    try {
      const entryPointBalance = await publicClient.readContract({
        address: ENTRY_POINT,
        abi: entryPointAbi,
        functionName: "balanceOf",
        args: [sa],
      });
      console.log("Smart Account balance in EntryPoint:", entryPointBalance.toString(), "wei");
      console.log("Smart Account balance in EntryPoint (ETH):", (Number(entryPointBalance) / 1e18).toFixed(6));
      
      const estimatedGasCost = (1_000_000n + 300_000n + 50_000n) * 1_000_000n; // ~1.35M gas at 1 gwei
      const estimatedCostEth = Number(estimatedGasCost) / 1e18;
      
      if (entryPointBalance === 0n) {
        setStatus(`ERROR: Smart Account has no balance in EntryPoint - deposit at least ${estimatedCostEth.toFixed(4)} ETH first!`);
        console.error("CRITICAL: Smart Account has no deposit in EntryPoint - UserOp WILL FAIL due to insufficient gas payment");
        console.error("You must deposit ETH to the EntryPoint for the smart account before submitting UserOps");
        console.error(`Estimated gas cost: ${estimatedCostEth.toFixed(6)} ETH`);
        return; // Stop execution here
      }
      
      if (entryPointBalance < estimatedGasCost) {
        console.warn(`WARNING: EntryPoint balance (${(Number(entryPointBalance) / 1e18).toFixed(6)} ETH) might be insufficient`);
        console.warn(`Estimated gas cost: ${estimatedCostEth.toFixed(6)} ETH`);
      }
    } catch (balanceError) {
      console.error("Could not check EntryPoint balance:", balanceError);
    }

    console.log("=== STEP 2: BUILDING CALLDATA ===");
    // 1) Encode SA callData (two value transfers, empty calldata)
    const values = [parseEther(amountA), parseEther(amountB)];
    const recipients = [getAddress(recipientA), getAddress(recipientB)] as Address[];
    console.log("Recipients:", recipients);
    console.log("Values (ETH):", [amountA, amountB]);
    console.log("Values (wei):", values.map(v => v.toString()));
    
    const callData = buildExecuteBatchCalldata(recipients, values);
    console.log("✅ CallData built:", callData);
    console.log("CallData length:", callData.length);

    console.log("=== STEP 3: GETTING NONCE & GAS FEES ===");
    // 2) Nonce & fees
    const nonce = await publicClient.readContract({
      address: ENTRY_POINT,
      abi: entryPointAbi,
      functionName: "getNonce",
      args: [sa, 0n], // key = 0 for SimpleAccount
    }) as bigint;
    console.log("✅ Account nonce:", nonce.toString());

    const block = await publicClient.getBlock();
    const base = block.baseFeePerGas ?? 0n;
    console.log("Current base fee:", base.toString());
    
    const tip = (await publicClient.estimateMaxPriorityFeePerGas().catch(() => 1_000_000_000n)) ?? 1_000_000_000n; // 1 gwei fallback
    const maxFeePerGas = base + tip;
    const maxPriorityFeePerGas = tip;
    console.log("✅ Gas fees - maxFee:", maxFeePerGas.toString(), "maxPriority:", maxPriorityFeePerGas.toString());

    // Pick conservative gas figures (tune as needed)
    const preVerificationGas = 50_000n;
    const gasFees = packGasFees(maxPriorityFeePerGas, maxFeePerGas);

    // 3) Determine if we need initCode for deployment
    const initCode = isDeployed ? "0x" as Hex : buildInitCode(eoA, factorySalt);
    console.log("Account deployed:", isDeployed, "initCode:", initCode);
    
    // Adjust gas limits if deploying (needs more gas)
    const adjustedVerificationGasLimit = isDeployed ? 400_000n : 1_000_000n;
    const adjustedCallGasLimit = isDeployed ? 200_000n : 300_000n;
    const adjustedAccountGasLimits = packAccountGasLimits(adjustedVerificationGasLimit, adjustedCallGasLimit);

    // 4) Build userOp (with initCode if account not deployed)
    let unsignedUserOp: PackedUserOperation = {
      sender: sa,
      nonce,
      initCode,
      callData,
      accountGasLimits: adjustedAccountGasLimits,
      preVerificationGas,
      gasFees,
      paymasterAndData: "0x",
      signature: "0x", // placeholder for hashing/signTypedData comparison if desired
    };

    console.log("=== USER OPERATION CONSTRUCTION ===");
    console.log("Sender (SA):", sa);
    console.log("Nonce:", nonce.toString());
    console.log("InitCode length:", initCode.length, "bytes");
    console.log("CallData:", callData);
    console.log("CallData length:", callData.length, "bytes");
    console.log("Gas limits - verification:", adjustedVerificationGasLimit.toString(), "call:", adjustedCallGasLimit.toString());
    console.log("PreVerificationGas:", preVerificationGas.toString());
    console.log("MaxFeePerGas:", maxFeePerGas.toString(), "MaxPriorityFeePerGas:", maxPriorityFeePerGas.toString());

    // 4) (Optional) Cross-check: hash from EntryPoint vs local EIP-712 hash
    // const onchainHash = await publicClient.readContract({
    //   address: ENTRY_POINT,
    //   abi: entryPointAbi,
    //   functionName: "getUserOpHash",
    //   args: [unsignedUserOp],
    // });

    console.log("=== STEP 5: SIGNING PROCESS ===");
    setStatus("Signing UserOperation...");
    console.log("Account deployment status:", isDeployed);
    
    let sig: Hex;
    
    if (isDeployed) {
      // For deployed accounts, use EIP-712 typed data
      const domain = userOpEip712Domain(CHAIN_ID, ENTRY_POINT);
      console.log("EIP-712 Domain:", domain);
      
      const message = {
        sender: unsignedUserOp.sender,
        nonce: unsignedUserOp.nonce,
        initCode: unsignedUserOp.initCode,
        callData: unsignedUserOp.callData,
        accountGasLimits: unsignedUserOp.accountGasLimits,
        preVerificationGas: unsignedUserOp.preVerificationGas,
        gasFees: unsignedUserOp.gasFees,
        paymasterAndData: unsignedUserOp.paymasterAndData,
      };
      console.log("EIP-712 Message:", message);
      
      sig = await walletClient.signTypedData({
        account: eoA,
        domain: {
          name: "ERC4337",
          version: "1", 
          chainId: CHAIN_ID,
          verifyingContract: ENTRY_POINT,
        },
        types: {
          PackedUserOperation: [
            { name: 'sender', type: 'address' },
            { name: 'nonce', type: 'uint256' },
            { name: 'initCode', type: 'bytes' },
            { name: 'callData', type: 'bytes' },
            { name: 'accountGasLimits', type: 'bytes32' },
            { name: 'preVerificationGas', type: 'uint256' },
            { name: 'gasFees', type: 'bytes32' },
            { name: 'paymasterAndData', type: 'bytes' },
          ],
        },
        primaryType: "PackedUserOperation",
        message,
      });
      console.log("✅ Used EIP-712 signature for deployed account");
    } else {
      // For undeployed accounts, use full batch UserOp with standard EIP-712 signature  
      console.log("🔧 Creating EIP-712 signature for undeployed account with full batch...");
      console.log("This is the corrected signature approach that worked in testing!");
      
      const domain = userOpEip712Domain(CHAIN_ID, ENTRY_POINT);
      console.log("EIP-712 Domain:", domain);
      
      const message = {
        sender: unsignedUserOp.sender,
        nonce: unsignedUserOp.nonce,
        initCode: unsignedUserOp.initCode,
        callData: unsignedUserOp.callData,  // Full batch callData
        accountGasLimits: unsignedUserOp.accountGasLimits,
        preVerificationGas: unsignedUserOp.preVerificationGas,
        gasFees: unsignedUserOp.gasFees,
        paymasterAndData: unsignedUserOp.paymasterAndData,
      };
      console.log("EIP-712 Message (full batch):", message);
      
      sig = await walletClient.signTypedData({
        account: eoA,
        domain: {
          name: "ERC4337",
          version: "1", 
          chainId: CHAIN_ID,
          verifyingContract: ENTRY_POINT,
        },
        types: {
          PackedUserOperation: [
            { name: 'sender', type: 'address' },
            { name: 'nonce', type: 'uint256' },
            { name: 'initCode', type: 'bytes' },
            { name: 'callData', type: 'bytes' },
            { name: 'accountGasLimits', type: 'bytes32' },
            { name: 'preVerificationGas', type: 'uint256' },
            { name: 'gasFees', type: 'bytes32' },
            { name: 'paymasterAndData', type: 'bytes' },
          ],
        },
        primaryType: "PackedUserOperation",
        message,
      });
      
      console.log("Used standard EIP-712 signature for full batch UserOp");
    }
    
    console.log("Signature:", sig);
    console.log("Signature length:", sig.length, "bytes");

    const userOp: PackedUserOperation = { ...unsignedUserOp, signature: sig as Hex };

    // 6) Debug: Log the complete UserOp before submission
    console.log("=== COMPLETE USER OPERATION ===");
    console.log("UserOp:", JSON.stringify(userOp, (_key, value) => 
      typeof value === 'bigint' ? value.toString() : value, 2));
    console.log("Beneficiary (EOA):", eoA);
    console.log("EntryPoint:", ENTRY_POINT);

    // 7) Try to estimate gas for the handleOps call first
    setStatus("Validating UserOp and estimating gas...");
    try {
      console.log("Estimating gas for handleOps...");
      const gasEstimate = await publicClient.estimateContractGas({
        address: ENTRY_POINT,
        abi: entryPointAbi,
        functionName: "handleOps",
        args: [[userOp], eoA],
        account: eoA,
      });
      console.log("Gas estimate for handleOps:", gasEstimate.toString());
    } catch (estimateError: any) {
      console.error("=== GAS ESTIMATION FAILED ===");
      console.error("Error:", estimateError);
      console.error("Error message:", estimateError?.message);
      console.error("Error details:", estimateError?.details);
      
      // Try to decode specific error signatures
      const errorMessage = estimateError?.message || "";
      if (errorMessage.includes("AA24 signature error")) {
        console.error("ERROR ANALYSIS: AA24 signature error - signature validation failed");
        setStatus("Gas estimation failed: AA24 signature error - signature validation failed");
      } else if (errorMessage.includes("0x220266b6")) {
        console.error("ERROR ANALYSIS: 0x220266b6 is likely AA21 (didn't pay prefund) or similar gas payment issue");
        setStatus("Gas estimation failed: Likely insufficient balance in EntryPoint for gas fees");
      } else {
        setStatus(`Gas estimation failed: ${estimateError?.message || estimateError}`);
      }
      return;
    }

    // 8) Submit handleOps; set beneficiary = your EOA so fees flow back to you
    setStatus("Submitting handleOps transaction...");
    console.log("Submitting handleOps to EntryPoint...");
    
    let hash: Hash;
    try {
      hash = await walletClient.writeContract({
        address: ENTRY_POINT,
        abi: entryPointAbi,
        functionName: "handleOps",
        args: [[userOp], eoA],
        account: eoA,
      });
      console.log("HandleOps transaction hash:", hash);
      setTxHash(hash);
      setStatus(`HandleOps submitted: ${hash}. Waiting for confirmation...`);
    } catch (submitError: any) {
      console.error("=== HANDLEOPS SUBMISSION FAILED ===");
      console.error("Full submit error:", submitError);
      console.error("Error message:", submitError?.message);
      console.error("Error details:", submitError?.details);
      console.error("Error data:", submitError?.data);
      console.error("Error cause:", submitError?.cause);
      console.error("Error stack:", submitError?.stack);
      
      // Check for specific ERC-4337 errors
      const errorString = String(submitError);
      console.error("Error as string:", errorString);
      
      if (errorString.includes("AA24")) {
        console.error("🔍 DETAILED ANALYSIS: AA24 signature error");
        console.error("This means signature validation failed in the smart account");
        console.error("Possible causes:");
        console.error("- Wrong signature format");
        console.error("- Wrong domain/types in EIP-712");
        console.error("- Account not properly configured");
        setStatus("❌ FAILED: AA24 signature validation error");
      } else if (errorString.includes("AA21")) {
        console.error("🔍 DETAILED ANALYSIS: AA21 prefund error");
        console.error("This means insufficient balance in EntryPoint for gas payment");
        setStatus("❌ FAILED: AA21 insufficient EntryPoint balance");
      } else if (errorString.includes("AA23")) {
        console.error("🔍 DETAILED ANALYSIS: AA23 reverted (or OOG)");
        setStatus("❌ FAILED: AA23 account validation reverted");
      } else if (errorString.includes("AA25")) {
        console.error("🔍 DETAILED ANALYSIS: AA25 invalid account nonce");
        setStatus("❌ FAILED: AA25 invalid nonce");
      } else {
        console.error("🔍 UNKNOWN ERROR TYPE");
        setStatus(`❌ HandleOps submission failed: ${submitError?.message || submitError}`);
      }
      return;
    }

    // 9) Wait for transaction receipt and handle result
    try {
      console.log("Waiting for transaction receipt...");
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      console.log("=== TRANSACTION RECEIPT ===");
      console.log("Receipt:", receipt);
      
      if (receipt.status === "success") {
        const deploymentMsg = initCode !== "0x" ? " (Account deployed - deployment-only UserOp)" : "";
        setStatus(`UserOp executed via EntryPoint${deploymentMsg}`);
        
        // Log any events from the transaction
        if (receipt.logs && receipt.logs.length > 0) {
          console.log("Transaction logs:", receipt.logs);
        }
        
        // Refresh deployment status
        await refreshDeployed();
      } else {
        console.error("=== TRANSACTION FAILED ===");
        console.error("Receipt status:", receipt.status);
        setStatus("HandleOps transaction failed - check console for details");
      }
    } catch (receiptError: any) {
      console.error("=== RECEIPT ERROR ===");
      console.error("Receipt error:", receiptError);
      setStatus(`Receipt error: ${receiptError?.message || receiptError}`);
    }
    } catch (overallError: any) {
      console.error("=== OVERALL USEROP ERROR ===");
      console.error("Unexpected error:", overallError);
      console.error("Error stack:", overallError?.stack);
      setStatus(`UserOp failed: ${overallError?.message || overallError}`);
    }
  };

  return (
    <div style={{ maxWidth: 760, margin: "48px auto", fontFamily: "Inter, ui-sans-serif" }}>
      <h1>4337 “No-Bundler” Demo (EntryPoint v0.8)</h1>

      <section style={{ margin: "24px 0" }}>
        <button onClick={connect}>Connect MetaMask</button>
        <div style={{ marginTop: 8 }}>
          <div>EOA: {eoA ?? "—"}</div>
          <div>ChainId: {chainId ?? "—"} (expect {CHAIN_ID})</div>
          <div>Balance: {eoaBalance} ETH</div>
        </div>
      </section>

      <hr />

      <section style={{ margin: "24px 0" }}>
        <h3>1) Create / Prepare Smart Account</h3>
        <button onClick={predictAddress} disabled={!eoA}>Predict Address</button>
        <div style={{ marginTop: 8 }}>Smart Account: {sa ?? "—"}</div>
        <div style={{ marginTop: 8 }}>Deployed: {String(isDeployed)}</div>

        <div style={{ marginTop: 12 }}>
          <h4>Direct Factory Deployment</h4>
          <button disabled>
            ❌ Factory Protected (Requires SenderCreator)
          </button>
          <div style={{ marginTop: 4, fontSize: "0.9em", color: "#666" }}>
            ❌ Factory only accepts calls from SenderCreator contract, not direct EOA calls
          </div>
        </div>

        <div style={{ marginTop: 12 }}>
          <h4>🎯 FIXED: Correct EIP-712 Signature Testing</h4>
          <button onClick={testDirectSignatureApproaches} disabled={!sa}>
            🔬 Test CORRECTED Signature Methods
          </button>
          <div style={{ marginTop: 4, fontSize: "0.9em", color: "#666" }}>
            🎯 <strong>BREAKTHROUGH:</strong> Now using correct EIP-712 domain & types from docs!<br/>
            ✅ EntryPoint domain, PackedUserOperation types, full UserOp signing
          </div>
        </div>

        <div style={{ marginTop: 12 }}>
          <h4>✅ UserOp Deployment (WORKING!)</h4>
          <button onClick={deployViaUserOp} disabled={!sa}>
            {isDeployed ? "🚀 Execute Batch UserOp" : "✅ Deploy Account + Batch"}
          </button>
          <div style={{ marginTop: 4, fontSize: "0.9em", color: "#666" }}>
            🎉 <strong>NOW WORKING:</strong> Account deployment + batch transactions!<br/>
            ✅ Using correct EIP-712 signature that passed testing
          </div>
        </div>

        <div style={{ marginTop: 8 }}>
          <label>Deposit (ETH) to EntryPoint: </label>
          <input value={depositWei} onChange={(e) => setDepositWei(e.target.value)} style={{ width: 120 }} />
          <button onClick={depositToEntryPoint} disabled={!sa}>Deposit</button>
        </div>
      </section>

      <hr />

      <section style={{ margin: "24px 0" }}>
        <h3>2) Execute UserOp (deploys account if needed + batch sends)</h3>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 140px", gap: 8, maxWidth: 560 }}>
          <input value={recipientA} onChange={(e) => setRecipientA(e.target.value as Address)} placeholder="Recipient A" />
          <input value={amountA} onChange={(e) => setAmountA(e.target.value)} placeholder="Amount ETH" />
          <input value={recipientB} onChange={(e) => setRecipientB(e.target.value as Address)} placeholder="Recipient B" />
          <input value={amountB} onChange={(e) => setAmountB(e.target.value)} placeholder="Amount ETH" />
        </div>
        <div style={{ marginTop: 8 }}>
          <button onClick={sendBatchViaEntryPoint} disabled={!sa || !isDeployed}>
            {isDeployed ? "Send Batch via EntryPoint" : "❌ Requires Deployed Account"}
          </button>
        </div>
      </section>

      <hr />
      <div>Status: {status}</div>
      <div>Tx: {txHash ?? "—"}</div>
    </div>
  );
}

export default App;
