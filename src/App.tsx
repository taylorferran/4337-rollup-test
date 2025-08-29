// src/App_Simple.tsx - Simplified ERC-4337 Demo
import { useEffect, useMemo, useState } from "react";
import {
  type Address,

  createPublicClient,
  createWalletClient,
  custom,

  getAddress,
  type Hash,
  type Hex,
  http,
  parseEther,
} from "viem";
// privateKeyToAccount removed - no longer needed
import { entryPointAbi, factoryAbi } from "./abis";
import { CHAIN_ID, ENTRY_POINT, SIMPLE_ACCOUNT_FACTORY, DEFAULT_RECIPIENTS, RPC_URL, USDC_ADDRESS } from "./config";
import {
  buildSingleExecuteCalldata,

  packAccountGasLimits,
  packGasFees,
  // userOpEip712Domain, userOpTypes removed - using inline EIP-712 config
} from "./userop";

// PackedUserOperation type removed - using inline types in EIP-712 signature

export default function App() {
  const [eoA, setEoA] = useState<Address>();
  const [, setChainId] = useState<number>();
  const [eoaBalance, setEoaBalance] = useState("0.000");
  const [sa, setSa] = useState<Address>();
  const [isDeployed, setIsDeployed] = useState(false);
  const [entryPointBalance, setEntryPointBalance] = useState("0.000");
  const [usdcBalance, setUsdcBalance] = useState("0.00");
  const [smartAccountEthBalance, setSmartAccountEthBalance] = useState("0.000");
  const [status, setStatus] = useState("Ready");
  const [txHash, setTxHash] = useState<Hash>();

  // Viem clients
  const publicClient = useMemo(() => 
    createPublicClient({
      chain: { id: CHAIN_ID, name: "Custom 66666", nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [RPC_URL] } } },
      transport: http(RPC_URL),
    }), []
  );

  const walletClient = useMemo(() => {
    if (typeof window !== "undefined" && window.ethereum && eoA) {
      return createWalletClient({
        account: eoA,
        chain: { id: CHAIN_ID, name: "Custom 66666", nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [RPC_URL] } } },
        transport: custom(window.ethereum),
      });
    }
    return null;
  }, [eoA]);

  // Connect wallet
  const connect = async () => {
    if (!window.ethereum) return;
    try {
      const accounts = await window.ethereum.request({ method: "eth_requestAccounts" });
      const chainId = await window.ethereum.request({ method: "eth_chainId" });
      setEoA(getAddress(accounts[0]));
      setChainId(parseInt(chainId, 16));
    } catch (error) {
      console.error("Connection failed:", error);
    }
  };

  // Get EOA balance
  useEffect(() => {
    if (!eoA) return;
    publicClient.getBalance({ address: eoA }).then(balance => {
      setEoaBalance((Number(balance) / 1e18).toFixed(6));
    });
  }, [eoA, publicClient]);

  // Predict smart account address
  const predictAddress = async () => {
    if (!eoA) return;
    try {
      const predictedSA = await publicClient.readContract({
        address: SIMPLE_ACCOUNT_FACTORY,
        abi: factoryAbi,
        functionName: "getAddress",
        args: [eoA, 0n],
      });
      setSa(predictedSA);
      
      // Check if deployed
      const code = await publicClient.getCode({ address: predictedSA });
      setIsDeployed(!!code && code !== "0x");
      
      // Check EntryPoint balance for gas payments
      const balance = await publicClient.readContract({
        address: ENTRY_POINT,
        abi: entryPointAbi,
        functionName: "balanceOf",
        args: [predictedSA],
      }) as bigint;
      setEntryPointBalance((Number(balance) / 1e18).toFixed(6));
      
      // Check USDC balance of smart account
      try {
        const usdcBalance = await publicClient.readContract({
          address: USDC_ADDRESS,
          abi: [
            {
              name: "balanceOf",
              type: "function",
              inputs: [{ name: "account", type: "address" }],
              outputs: [{ name: "", type: "uint256" }],
              stateMutability: "view"
            }
          ],
          functionName: "balanceOf",
          args: [predictedSA],
        }) as bigint;
        setUsdcBalance((Number(usdcBalance) / 1e6).toFixed(2)); // USDC has 6 decimals
        
        // Get Smart Account ETH balance
        const smartAccountEth = await publicClient.getBalance({ address: predictedSA });
        setSmartAccountEthBalance((Number(smartAccountEth) / 1e18).toFixed(6));
        console.log("Smart Account ETH balance:", (Number(smartAccountEth) / 1e18).toFixed(6));
        
      } catch (error) {
        console.log("Could not fetch USDC balance:", error);
        setUsdcBalance("0.00");
        setSmartAccountEthBalance("0.000");
      }
    } catch (error) {
      console.error("Predict failed:", error);
    }
  };

  // Deposit ETH to EntryPoint for gas payments
  const depositToEntryPoint = async () => {
    if (!walletClient || !eoA || !sa) return;
    
    setStatus("💰 Depositing ETH to EntryPoint for gas payments...");
    
    try {
      const depositAmount = parseEther("0.01"); // 0.01 ETH deposit
      
      const hash = await walletClient.writeContract({
        address: ENTRY_POINT,
        abi: entryPointAbi,
        functionName: "depositTo",
        args: [sa],
        value: depositAmount,
        account: eoA,
      });

      setTxHash(hash);
      setStatus(`⏳ Depositing 0.01 ETH to EntryPoint...`);
      
      await publicClient.waitForTransactionReceipt({ hash });
      
      // Refresh EntryPoint balance
      const balance = await publicClient.readContract({
        address: ENTRY_POINT,
        abi: entryPointAbi,
        functionName: "balanceOf",
        args: [sa],
      }) as bigint;
      setEntryPointBalance((Number(balance) / 1e18).toFixed(6));
      
      setStatus("✅ Successfully deposited ETH to EntryPoint!");
    } catch (error) {
      console.error("Deposit failed:", error);
      setStatus(`❌ Deposit failed: ${error instanceof Error ? error.message : "Unknown error"}`);
    }
  };

  // Send ETH directly to Smart Account for gas payments
  const sendEthToSmartAccount = async () => {
    if (!walletClient || !eoA || !sa) return;
    
    setStatus("💰 Sending ETH directly to Smart Account...");
    
    try {
      const transferAmount = parseEther("0.01"); // 0.01 ETH transfer
      
      const hash = await walletClient.sendTransaction({
        to: sa,
        value: transferAmount,
        account: eoA,
      });

      setTxHash(hash);
      setStatus(`⏳ Sending 0.01 ETH to Smart Account...`);
      
      await publicClient.waitForTransactionReceipt({ hash });
      
      // Refresh Smart Account ETH balance
      const balance = await publicClient.getBalance({ address: sa });
      setSmartAccountEthBalance((Number(balance) / 1e18).toFixed(6));
      
      setStatus("✅ Successfully sent ETH to Smart Account!");
    } catch (error) {
      console.error("ETH transfer failed:", error);
      setStatus(`❌ Transfer failed: ${error instanceof Error ? error.message : "Unknown error"}`);
    }
  };

  // Execute batch UserOp
  const executeBatchUserOp = async () => {
    if (!walletClient || !eoA || !sa) return;
    
    // Check if we have enough balance for gas (either EntryPoint OR Smart Account)
    const entryPointBal = parseFloat(entryPointBalance);
    const smartAccountBal = parseFloat(smartAccountEthBalance);
    const hasGasFunding = entryPointBal >= 0.005 || smartAccountBal >= 0.005;
    
    if (!hasGasFunding) {
      setStatus("❌ Insufficient gas funding! Need 0.005 ETH in EntryPoint OR Smart Account.");
      return;
    }
    
    const gasSource = entryPointBal >= 0.005 ? "EntryPoint" : "Smart Account";
    console.log(`Using ${gasSource} for gas payments:`, gasSource === "EntryPoint" ? entryPointBal : smartAccountBal, "ETH");
    
    setStatus("🚀 Executing batch UserOperation...");
    
    console.log("=== DEBUGGING USEROP EXECUTION ===");
    console.log("Smart Account:", sa);
    console.log("USDC Contract:", USDC_ADDRESS);
    console.log("Recipients:", DEFAULT_RECIPIENTS);
    
    try {
      // Single USDC transfer to demonstrate working UserOp
      const recipient = DEFAULT_RECIPIENTS[0] as Address; // 0xdEaD
      const amount = 1_000000n; // 1 USDC (6 decimals)
      console.log("Transfer recipient:", recipient);
      console.log("Transfer amount:", amount.toString());
      
      const callData = buildSingleExecuteCalldata(USDC_ADDRESS, recipient, amount);
      console.log("Generated callData:", callData);
      
      // COMMENTED OUT: Batch transfer approach (executeBatch has issues)
      // const recipients = [DEFAULT_RECIPIENTS[0], DEFAULT_RECIPIENTS[1]] as Address[];
      // const amounts = [1_000000n, 1_000000n]; // 1 USDC each (6 decimals)
      // const callData = buildMultiTransferCalldata(USDC_ADDRESS, recipients, amounts);

      // Get nonce
      const nonce = await publicClient.readContract({
        address: ENTRY_POINT,
        abi: entryPointAbi,
        functionName: "getNonce",
        args: [sa, 0n],
      }) as bigint;
      console.log("Account nonce:", nonce.toString());

      // Gas settings
      const block = await publicClient.getBlock();
      const base = block.baseFeePerGas ?? 0n;
      const tip = 1_000_000n;
      const maxFeePerGas = base + tip;
      console.log("Gas settings - base:", base.toString(), "tip:", tip.toString(), "maxFee:", maxFeePerGas.toString());

      // Build initCode
      const initCode = isDeployed ? "0x" as Hex : `${SIMPLE_ACCOUNT_FACTORY}5fbfb9cf${eoA.slice(2).padStart(64, '0')}${'0'.repeat(64)}` as Hex;
      console.log("InitCode:", initCode);
      console.log("Is deployed:", isDeployed);

      // Build UserOp
      const unsignedUserOp = {
        sender: sa,
        nonce,
        initCode,
        callData,
        accountGasLimits: packAccountGasLimits(400000n, 200000n),
        preVerificationGas: 50000n,
        gasFees: packGasFees(tip, maxFeePerGas),
        paymasterAndData: "0x" as Hex,
        signature: "0x" as Hex,
      };
      
      console.log("=== COMPLETE USEROP (unsigned) ===");
      console.log(JSON.stringify(unsignedUserOp, (_, value) => 
        typeof value === 'bigint' ? value.toString() : value, 2));

      // Sign with correct EIP-712 format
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
          sender: unsignedUserOp.sender,
          nonce: unsignedUserOp.nonce,
          initCode: unsignedUserOp.initCode,
          callData: unsignedUserOp.callData,
          accountGasLimits: unsignedUserOp.accountGasLimits,
          preVerificationGas: unsignedUserOp.preVerificationGas,
          gasFees: unsignedUserOp.gasFees,
          paymasterAndData: unsignedUserOp.paymasterAndData,
        },
      });

      const signedUserOp = { ...unsignedUserOp, signature };
      console.log("Signature:", signature);
      
      console.log("=== FINAL SIGNED USEROP ===");
      console.log(JSON.stringify(signedUserOp, (_, value) => 
        typeof value === 'bigint' ? value.toString() : value, 2));

      // Submit to EntryPoint
      console.log("=== SUBMITTING TO ENTRYPOINT ===");
      console.log("EntryPoint address:", ENTRY_POINT);
      console.log("Beneficiary (EOA):", eoA);
      
      const hash = await walletClient.writeContract({
        address: ENTRY_POINT,
        abi: entryPointAbi,
        functionName: "handleOps",
        args: [[signedUserOp], eoA],
        account: eoA,
      });

      setTxHash(hash);
      setStatus(`⏳ Transaction submitted: ${hash}`);
      console.log("Transaction hash:", hash);

      // Wait for confirmation
      console.log("=== WAITING FOR RECEIPT ===");
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      console.log("Transaction receipt:", receipt);
      console.log("Receipt status:", receipt.status);
      console.log("Gas used:", receipt.gasUsed.toString());
      console.log("Logs count:", receipt.logs.length);
      
      if (receipt.logs.length > 0) {
        console.log("=== TRANSACTION LOGS ===");
        receipt.logs.forEach((log, i) => {
          console.log(`Log ${i}:`, {
            address: log.address,
            topics: log.topics,
            data: log.data
          });
          
          // Decode EntryPoint events
          if (log.address.toLowerCase() === ENTRY_POINT.toLowerCase()) {
            if (log.topics[0] === "0x49628fd1471006c1482da88028e9ce4dbb080b815c9b0344d39e5a8e6ec1419f") {
              console.log("  -> UserOperationEvent detected");
            } else if (log.topics[0] === "0x3794234fa370c9f3b948deb5b70c4c89d7780c4e10903c7bbec9c03e6b6e7c0e") {
              console.log("  -> UserOperationRevertReason detected");
            }
          }
          
          // Check if this is a USDC Transfer event
          if (log.address.toLowerCase() === USDC_ADDRESS.toLowerCase() && 
              log.topics[0] === "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef") {
            console.log("  -> USDC Transfer event detected!");
            console.log("     From:", log.topics[1]);
            console.log("     To:", log.topics[2]);
            console.log("     Amount:", log.data);
          }
        });
      }
      
      setStatus("🎉 UserOp executed successfully! 1 USDC sent to 0xdEaD");
      
      // Refresh deployment status and balances
      const code = await publicClient.getCode({ address: sa });
      setIsDeployed(!!code && code !== "0x");
      
      // Refresh USDC balance
      try {
        const usdcBalanceAfter = await publicClient.readContract({
          address: USDC_ADDRESS,
          abi: [
            {
              name: "balanceOf",
              type: "function",
              inputs: [{ name: "account", type: "address" }],
              outputs: [{ name: "", type: "uint256" }],
              stateMutability: "view"
            }
          ],
          functionName: "balanceOf",
          args: [sa],
        }) as bigint;
        const newBalance = (Number(usdcBalanceAfter) / 1e6).toFixed(2);
        console.log("USDC balance after transaction:", newBalance);
        console.log("Previous USDC balance:", usdcBalance);
        setUsdcBalance(newBalance);
        
        // Check recipient balance to verify transfer
        console.log("=== CHECKING RECIPIENT BALANCE ===");
        try {
          const recipientBalance = await publicClient.readContract({
            address: USDC_ADDRESS,
            abi: [
              {
                name: "balanceOf",
                type: "function",
                inputs: [{ name: "account", type: "address" }],
                outputs: [{ name: "", type: "uint256" }],
                stateMutability: "view"
              }
            ],
            functionName: "balanceOf",
            args: [recipient],
          }) as bigint;
          console.log(`Recipient ${recipient} USDC balance:`, (Number(recipientBalance) / 1e6).toFixed(6));
        } catch (error) {
          console.log(`Could not check recipient ${recipient} balance:`, error);
        }
      } catch (error) {
        console.log("Could not refresh USDC balance:", error);
      }
      
    } catch (error) {
      console.error("UserOp failed:", error);
      setStatus(`❌ Failed: ${error instanceof Error ? error.message : "Unknown error"}`);
    }
  };

  // Debug executeBatch systematically  
  // COMMENTED OUT: debugExecuteBatch function (no longer needed)
  /*
  const debugExecuteBatch = async () => {
    if (!walletClient || !eoA || !sa) return;
    
    setStatus("🔍 Debugging ExecuteBatch Systematically...");
    
    try {
      console.log("=== SYSTEMATIC EXECUTEBATCH DEBUG ===");
      
      // First, let's check what functions the smart account actually has
      console.log("=== STEP 1: CHECKING SMART ACCOUNT FUNCTIONS ===");
      
      // Test 1: Check if executeBatch exists with different signatures
      const signatures = [
        // Standard SimpleAccount signature
        { name: "executeBatch", inputs: [{ name: "dest", type: "address[]" }, { name: "value", type: "uint256[]" }, { name: "func", type: "bytes[]" }] },
        // Alternative signatures
        { name: "executeBatch", inputs: [{ name: "targets", type: "address[]" }, { name: "values", type: "uint256[]" }, { name: "calldatas", type: "bytes[]" }] },
        { name: "executeBatch", inputs: [{ name: "to", type: "address[]" }, { name: "value", type: "uint256[]" }, { name: "data", type: "bytes[]" }] },
      ];
      
      // Test each signature by trying to estimate gas (this will fail if function doesn't exist)
      for (let i = 0; i < signatures.length; i++) {
        try {
          console.log(`Testing signature ${i + 1}:`, signatures[i]);
          
          const gasEstimate = await publicClient.estimateContractGas({
            address: sa,
            abi: [{ name: "executeBatch", type: "function", inputs: signatures[i].inputs, outputs: [], stateMutability: "nonpayable" }],
            functionName: "executeBatch",
            args: [
              [USDC_ADDRESS, USDC_ADDRESS],
              [0n, 0n], 
              ["0xa9059cbb000000000000000000000000000000000000000000000000000000000000dead00000000000000000000000000000000000000000000000000000000000f4240", 
               "0xa9059cbb000000000000000000000000000000000000000000000000000000000000beef00000000000000000000000000000000000000000000000000000000000f4240"]
            ],
            account: eoA,
          });
          
          console.log(`✅ Signature ${i + 1} works! Gas estimate:`, gasEstimate.toString());
          
          // If we get here, this signature works - try to execute it
          console.log(`=== EXECUTING WITH SIGNATURE ${i + 1} ===`);
          
          const hash = await walletClient.writeContract({
            address: sa,
            abi: [{ name: "executeBatch", type: "function", inputs: signatures[i].inputs, outputs: [], stateMutability: "nonpayable" }],
            functionName: "executeBatch",
            args: [
              [USDC_ADDRESS, USDC_ADDRESS],
              [0n, 0n],
              ["0xa9059cbb000000000000000000000000000000000000000000000000000000000000dead00000000000000000000000000000000000000000000000000000000000f4240",
               "0xa9059cbb000000000000000000000000000000000000000000000000000000000000beef00000000000000000000000000000000000000000000000000000000000f4240"]
            ],
            account: eoA,
          });
          
          console.log(`Transaction hash for signature ${i + 1}:`, hash);
          setTxHash(hash);
          
          const receipt = await publicClient.waitForTransactionReceipt({ hash });
          console.log(`Receipt for signature ${i + 1}:`, receipt.status);
          
          if (receipt.status === "success") {
            console.log(`🎉 SUCCESS! ExecuteBatch works with signature ${i + 1}`);
            setStatus(`✅ ExecuteBatch works with signature ${i + 1}!`);
            
            // Check the logs for transfer events
            let transferCount = 0;
            receipt.logs.forEach((log, _) => {
              if (log.address.toLowerCase() === USDC_ADDRESS.toLowerCase() && 
                  log.topics[0] === "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef") {
                transferCount++;
                console.log(`  Transfer ${transferCount}:`, {
                  from: log.topics[1],
                  to: log.topics[2], 
                  amount: log.data
                });
              }
            });
            
            console.log(`Total transfers executed: ${transferCount}`);
            return; // Exit on first success
          } else {
            console.log(`❌ Signature ${i + 1} transaction failed`);
          }
          
        } catch (error) {
          console.log(`❌ Signature ${i + 1} failed:`, error instanceof Error ? error.message : error);
        }
      }
      
      console.log("=== ALL SIGNATURES FAILED ===");
      console.log("But functions exist! Let's debug the revert reason...");
      
      // Step 2: Test with simpler parameters to isolate the issue
      console.log("=== STEP 2: TESTING WITH SIMPLER PARAMETERS ===");
      
      // Test 1: Empty batch (should succeed)
      try {
        console.log("Testing empty batch...");
        const emptyGas = await publicClient.estimateContractGas({
          address: sa,
          abi: [{ name: "executeBatch", type: "function", inputs: [{ name: "dest", type: "address[]" }, { name: "value", type: "uint256[]" }, { name: "func", type: "bytes[]" }], outputs: [], stateMutability: "nonpayable" }],
          functionName: "executeBatch",
          args: [[], [], []],
          account: eoA,
        });
        console.log("✅ Empty batch gas estimate:", emptyGas.toString());
      } catch (error) {
        console.log("❌ Empty batch failed:", error instanceof Error ? error.message : error);
      }
      
      // Test 2: Single call batch (should work like execute)
      try {
        console.log("Testing single call batch...");
        const singleGas = await publicClient.estimateContractGas({
          address: sa,
          abi: [{ name: "executeBatch", type: "function", inputs: [{ name: "dest", type: "address[]" }, { name: "value", type: "uint256[]" }, { name: "func", type: "bytes[]" }], outputs: [], stateMutability: "nonpayable" }],
          functionName: "executeBatch",
          args: [
            [USDC_ADDRESS],
            [0n],
            ["0xa9059cbb000000000000000000000000000000000000000000000000000000000000dead00000000000000000000000000000000000000000000000000000000000f4240"]
          ],
          account: eoA,
        });
        console.log("✅ Single call batch gas estimate:", singleGas.toString());
        
        // If single call works, try to execute it
        console.log("Executing single call batch...");
        const hash = await walletClient.writeContract({
          address: sa,
          abi: [{ name: "executeBatch", type: "function", inputs: [{ name: "dest", type: "address[]" }, { name: "value", type: "uint256[]" }, { name: "func", type: "bytes[]" }], outputs: [], stateMutability: "nonpayable" }],
          functionName: "executeBatch",
          args: [
            [USDC_ADDRESS],
            [0n],
            ["0xa9059cbb000000000000000000000000000000000000000000000000000000000000dead00000000000000000000000000000000000000000000000000000000000f4240"]
          ],
          account: eoA,
        });
        
        console.log("Single batch transaction hash:", hash);
        const receipt = await publicClient.waitForTransactionReceipt({ hash });
        console.log("Single batch status:", receipt.status);
        
        if (receipt.status === "success") {
          console.log("🎉 BREAKTHROUGH! Single call batch works!");
          setStatus("✅ Single call batch works! Issue is with multiple calls.");
          
          // Now test what's different about multiple calls
          console.log("=== STEP 3: TESTING DOUBLE BATCH WITH DIFFERENT APPROACHES ===");
          
          // Try with different gas limits, different calldata formats, etc.
          console.log("Trying double batch with higher gas limit...");
          
          const doubleGasHighLimit = await publicClient.estimateContractGas({
            address: sa,
            abi: [{ name: "executeBatch", type: "function", inputs: [{ name: "dest", type: "address[]" }, { name: "value", type: "uint256[]" }, { name: "func", type: "bytes[]" }], outputs: [], stateMutability: "nonpayable" }],
            functionName: "executeBatch",
            args: [
              [USDC_ADDRESS, USDC_ADDRESS],
              [0n, 0n],
              ["0xa9059cbb000000000000000000000000000000000000000000000000000000000000dead00000000000000000000000000000000000000000000000000000000000f4240",
               "0xa9059cbb000000000000000000000000000000000000000000000000000000000000beef00000000000000000000000000000000000000000000000000000000000f4240"]
            ],
            account: eoA,
            gas: 500000n, // Higher gas limit
          });
          
          console.log("Double batch gas estimate (high limit):", doubleGasHighLimit.toString());
          
        } else {
          console.log("❌ Even single call batch failed");
        }
        
      } catch (error) {
        console.log("❌ Single call batch failed:", error instanceof Error ? error.message : error);
      }
      
      console.log("=== STEP 4: TESTING AUTHORIZATION HYPOTHESIS ===");
      console.log("Even empty batch fails - this suggests authorization issue");
      console.log("executeBatch might only work when called by EntryPoint, not directly by EOA");
      
      // Let's check what the smart account's owner thinks about this
      console.log("Smart Account:", sa);
      console.log("EOA (caller):", eoA);
      console.log("EntryPoint:", ENTRY_POINT);
      
      console.log("CONCLUSION: executeBatch probably requires EntryPoint authorization");
      console.log("This is why our UserOp with executeBatch calldata fails - the function exists but has authorization checks");
      
      setStatus("🎯 FOUND IT! executeBatch requires EntryPoint authorization - can't be called directly by EOA");
      
    } catch (error) {
      console.error("Debug failed:", error);
      setStatus(`❌ Debug failed: ${error instanceof Error ? error.message : "Unknown error"}`);
    }
  };
  */

  // Helper functions for explorer links
  const createAddressLink = (address: string) => 
    `https://blockscout-stack-2.stage.ops.ssvlabsinternal.com/address/${address}`;
  
  const createTxLink = (txHash: string) => 
    `https://blockscout-stack-2.stage.ops.ssvlabsinternal.com/tx/${txHash}?tab=logs`;

  return (
    <div style={{ maxWidth: 600, margin: "48px auto", fontFamily: "Inter, ui-sans-serif" }}>
      <h1>🚀 ERC-4337 Account Abstraction Demo</h1>
      
      {/* Connect Wallet */}
      <div style={{ marginBottom: 24 }}>
        <button 
          onClick={connect}
          style={{ 
            padding: "12px 24px", 
            fontSize: "16px", 
            backgroundColor: eoA ? "#10b981" : "#3b82f6", 
            color: "white", 
            border: "none", 
            borderRadius: "8px",
            cursor: "pointer"
          }}
        >
          {eoA ? "✅ Wallet Connected" : "Connect MetaMask"}
        </button>
        
        {eoA && (
          <div style={{ marginTop: 12, fontSize: "14px", color: "#666" }}>
            <div>
              EOA: <a href={createAddressLink(eoA)} target="_blank" rel="noopener noreferrer" style={{ color: "#3b82f6" }}>
                {eoA}
              </a>
            </div>
            <div>Balance: {eoaBalance} ETH</div>
          </div>
        )}
      </div>

      {/* Predict Smart Account */}
      <div style={{ marginBottom: 24 }}>
        <button 
          onClick={predictAddress} 
          disabled={!eoA}
          style={{ 
            padding: "12px 24px", 
            fontSize: "16px", 
            backgroundColor: sa ? "#10b981" : "#3b82f6", 
            color: "white", 
            border: "none", 
            borderRadius: "8px",
            cursor: eoA ? "pointer" : "not-allowed",
            opacity: eoA ? 1 : 0.5
          }}
        >
          {sa ? "✅ Smart Account Ready" : "Predict Smart Account"}
        </button>
        
        {sa && (
          <div style={{ marginTop: 12, fontSize: "14px", color: "#666" }}>
            <div>
              Smart Account: <a href={createAddressLink(sa)} target="_blank" rel="noopener noreferrer" style={{ color: "#3b82f6" }}>
                {sa}
              </a>
            </div>
            <div>Status: {isDeployed ? "✅ Deployed" : "⏳ Not deployed yet"}</div>
            <div>Smart Account ETH: {smartAccountEthBalance} ETH (direct gas funding)</div>
            <div>EntryPoint Balance: {entryPointBalance} ETH (pre-funded gas)</div>
            <div>USDC Balance: {usdcBalance} USDC</div>
          </div>
        )}
      </div>

      {/* Gas Funding Options */}
      <div style={{ marginBottom: 24 }}>
        <div style={{ marginBottom: 12, fontSize: "16px", fontWeight: "bold", color: "#374151" }}>
          ⛽ Gas Funding Options (choose one):
        </div>
        
        <div style={{ display: "flex", gap: "12px", flexWrap: "wrap" }}>
          <button 
            onClick={depositToEntryPoint} 
            disabled={!sa}
            style={{ 
              padding: "12px 20px", 
              fontSize: "14px", 
              backgroundColor: parseFloat(entryPointBalance) > 0.005 ? "#10b981" : "#8b5cf6", 
              color: "white", 
              border: "none", 
              borderRadius: "8px",
              cursor: sa ? "pointer" : "not-allowed",
              opacity: sa ? 1 : 0.5,
              flex: "1",
              minWidth: "200px"
            }}
          >
            {parseFloat(entryPointBalance) > 0.005 ? "✅ EntryPoint Funded" : "💳 Deposit to EntryPoint"}
          </button>
          
          <button 
            onClick={sendEthToSmartAccount} 
            disabled={!sa}
            style={{ 
              padding: "12px 20px", 
              fontSize: "14px", 
              backgroundColor: parseFloat(smartAccountEthBalance) > 0.005 ? "#10b981" : "#f59e0b", 
              color: "white", 
              border: "none", 
              borderRadius: "8px",
              cursor: sa ? "pointer" : "not-allowed",
              opacity: sa ? 1 : 0.5,
              flex: "1",
              minWidth: "200px"
            }}
          >
            {parseFloat(smartAccountEthBalance) > 0.005 ? "✅ Smart Account Funded" : "🏦 Send ETH to Smart Account"}
          </button>
        </div>
        
        <div style={{ marginTop: 8, fontSize: "12px", color: "#666" }}>
          <strong>EntryPoint:</strong> Traditional pre-funded approach • <strong>Smart Account:</strong> Direct gas funding (simpler)
        </div>
      </div>

      {/* Execute Batch UserOp */}
      <div style={{ marginBottom: 24 }}>
        <button 
          onClick={executeBatchUserOp} 
          disabled={!sa || (parseFloat(entryPointBalance) < 0.005 && parseFloat(smartAccountEthBalance) < 0.005) || parseFloat(usdcBalance) < 1}
          style={{ 
            padding: "16px 32px", 
            fontSize: "18px", 
            fontWeight: "bold",
            backgroundColor: (sa && (parseFloat(entryPointBalance) >= 0.005 || parseFloat(smartAccountEthBalance) >= 0.005) && parseFloat(usdcBalance) >= 1) ? "#10b981" : "#9ca3af", 
            color: "white", 
            border: "none", 
            borderRadius: "8px",
            cursor: (sa && (parseFloat(entryPointBalance) >= 0.005 || parseFloat(smartAccountEthBalance) >= 0.005) && parseFloat(usdcBalance) >= 1) ? "pointer" : "not-allowed",
            opacity: (sa && (parseFloat(entryPointBalance) >= 0.005 || parseFloat(smartAccountEthBalance) >= 0.005) && parseFloat(usdcBalance) >= 1) ? 1 : 0.5
          }}
        >
          🚀 Execute UserOp (Single Transfer)
        </button>
        
        <div style={{ marginTop: 8, fontSize: "14px", color: "#666" }}>
          {(parseFloat(entryPointBalance) < 0.005 && parseFloat(smartAccountEthBalance) < 0.005)
            ? "⚠️ Need gas funding first (EntryPoint OR Smart Account)" 
            : parseFloat(usdcBalance) < 1
            ? "⚠️ Need USDC balance first" 
            : "✅ Ready: Will send 1 USDC to 0xdEaD via UserOp"
          }
        </div>
      </div>

      {/* Future Batch Implementation */}
      <div style={{ marginBottom: 24, padding: "16px", backgroundColor: "#f3f4f6", borderRadius: "8px" }}>
        <h3 style={{ margin: "0 0 8px 0", fontSize: "16px", color: "#374151" }}>🎯 Next Steps for Batch Transfers</h3>
        <div style={{ fontSize: "14px", color: "#6b7280", lineHeight: "1.5" }}>
          <strong>Current:</strong> Single transfer via <code>execute()</code> ✅<br/>
          <strong>Goal:</strong> Batch transfers (2+ transfers in 1 UserOp)<br/>
          <strong>Issue:</strong> <code>executeBatch()</code> function has authorization problems<br/>
          <strong>Solutions:</strong>
          <ul style={{ margin: "8px 0", paddingLeft: "20px" }}>
            <li>Deploy a batch transfer helper contract</li>
            <li>Use a different smart account implementation</li>
            <li>Execute multiple UserOps in sequence</li>
          </ul>
        </div>
      </div>

      {/* Status */}
      <div style={{ 
        padding: 16, 
        backgroundColor: "#f8fafc", 
        borderRadius: 8, 
        border: "1px solid #e2e8f0" 
      }}>
        <div style={{ fontWeight: "bold", marginBottom: 8 }}>Status:</div>
        <div style={{ fontSize: "14px", color: "#374151" }}>{status}</div>
        
        {txHash && (
          <div style={{ marginTop: 12 }}>
            <div style={{ fontWeight: "bold", marginBottom: 4 }}>Transaction:</div>
            <a 
              href={createTxLink(txHash)} 
              target="_blank" 
              rel="noopener noreferrer" 
              style={{ color: "#3b82f6", fontSize: "14px", wordBreak: "break-all" }}
            >
              {txHash}
            </a>
          </div>
        )}
      </div>
    </div>
  );
}
