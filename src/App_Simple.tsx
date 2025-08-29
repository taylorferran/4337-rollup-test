// src/App_Simple.tsx - Simplified ERC-4337 Demo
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

type PackedUserOperation = {
  sender: Address;
  nonce: bigint;
  initCode: Hex;
  callData: Hex;
  accountGasLimits: Hex;
  preVerificationGas: bigint;
  gasFees: Hex;
  paymasterAndData: Hex;
  signature: Hex;
};

export default function App() {
  const [eoA, setEoA] = useState<Address>();
  const [chainId, setChainId] = useState<number>();
  const [eoaBalance, setEoaBalance] = useState("0.000");
  const [sa, setSa] = useState<Address>();
  const [isDeployed, setIsDeployed] = useState(false);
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
    } catch (error) {
      console.error("Predict failed:", error);
    }
  };

  // Execute batch UserOp
  const executeBatchUserOp = async () => {
    if (!walletClient || !eoA || !sa) return;
    
    setStatus("🚀 Executing batch UserOperation...");
    
    try {
      // Build callData for batch transaction
      const recipients = [DEFAULT_RECIPIENTS[0], DEFAULT_RECIPIENTS[1]] as Address[];
      const values = [parseEther("0.001"), parseEther("0.002")];
      const callData = buildExecuteBatchCalldata(recipients, values);

      // Get nonce
      const nonce = await publicClient.readContract({
        address: ENTRY_POINT,
        abi: entryPointAbi,
        functionName: "getNonce",
        args: [sa, 0n],
      }) as bigint;

      // Gas settings
      const block = await publicClient.getBlock();
      const base = block.baseFeePerGas ?? 0n;
      const tip = 1_000_000n;
      const maxFeePerGas = base + tip;

      // Build UserOp
      const unsignedUserOp = {
        sender: sa,
        nonce,
        initCode: isDeployed ? "0x" as Hex : `${SIMPLE_ACCOUNT_FACTORY}5fbfb9cf${eoA.slice(2).padStart(64, '0')}${'0'.repeat(64)}` as Hex,
        callData,
        accountGasLimits: packAccountGasLimits(400000n, 200000n),
        preVerificationGas: 50000n,
        gasFees: packGasFees(tip, maxFeePerGas),
        paymasterAndData: "0x" as Hex,
        signature: "0x" as Hex,
      };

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

      // Submit to EntryPoint
      const hash = await walletClient.writeContract({
        address: ENTRY_POINT,
        abi: entryPointAbi,
        functionName: "handleOps",
        args: [[signedUserOp], eoA],
        account: eoA,
      });

      setTxHash(hash);
      setStatus(`✅ Transaction submitted: ${hash}`);

      // Wait for confirmation
      await publicClient.waitForTransactionReceipt({ hash });
      setStatus("🎉 Batch UserOp executed successfully!");
      
      // Refresh deployment status
      const code = await publicClient.getCode({ address: sa });
      setIsDeployed(!!code && code !== "0x");
      
    } catch (error) {
      console.error("UserOp failed:", error);
      setStatus(`❌ Failed: ${error instanceof Error ? error.message : "Unknown error"}`);
    }
  };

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
          </div>
        )}
      </div>

      {/* Execute Batch UserOp */}
      <div style={{ marginBottom: 24 }}>
        <button 
          onClick={executeBatchUserOp} 
          disabled={!sa}
          style={{ 
            padding: "16px 32px", 
            fontSize: "18px", 
            fontWeight: "bold",
            backgroundColor: "#f59e0b", 
            color: "white", 
            border: "none", 
            borderRadius: "8px",
            cursor: sa ? "pointer" : "not-allowed",
            opacity: sa ? 1 : 0.5
          }}
        >
          🚀 Execute Batch UserOp
        </button>
        
        <div style={{ marginTop: 8, fontSize: "14px", color: "#666" }}>
          Sends 0.001 ETH to 0xdEaD and 0.002 ETH to 0xbEEF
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
