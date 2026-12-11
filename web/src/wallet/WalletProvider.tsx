// The wallet connection: CCC's React connector, as the Nervos docs recommend for dApps.
// https://docs.nervos.org/docs/integrate-wallets/ccc-wallet
// Testnet only (D2), and only JoyID (P1-3 plan): it's the wallet we test external funding with.
// The props come from the package's types (@ckb-ccc/connector-react 2.3.1, dist/hooks/useCcc.d.ts).
import { ccc } from "@ckb-ccc/connector-react";
import type { ReactNode } from "react";

const TESTNET = new ccc.ClientPublicTestnet();

const isJoyId = async (signerInfo: ccc.SignerInfo) => signerInfo.signer.signType === ccc.SignerSignType.JoyId;

export function WalletProvider({ children }: { children: ReactNode }) {
  return (
    <ccc.Provider
      name="Oppalix"
      defaultClient={TESTNET}
      clientOptions={[{ name: "CKB Testnet", client: TESTNET }]}
      signerFilter={isJoyId}
      hideKhie
    >
      {children}
    </ccc.Provider>
  );
}
