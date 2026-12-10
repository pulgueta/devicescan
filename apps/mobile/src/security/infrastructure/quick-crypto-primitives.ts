import QuickCrypto from "react-native-quick-crypto";

import { nodeCryptoPrimitives } from "./node-crypto-primitives";

/** AES-256-GCM and HKDF-SHA256 from OpenSSL through `react-native-quick-crypto` (a Nitro module). */
export const quickCryptoPrimitives = nodeCryptoPrimitives(QuickCrypto);
