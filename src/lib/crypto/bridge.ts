/**
 * crypto/bridge.ts
 *
 * 문턱 암호 핵심 구현
 *
 * 설계 방식 (대학 3학년 수준 / 실제 동작):
 *
 * [DKG - Additive Secret Sharing over 소수체]
 *   - 각 멤버 i가 랜덤 비밀 sᵢ ∈ Zₚ 생성
 *   - 공개키 조각: Yᵢ = g^sᵢ mod p  (이산 로그)
 *   - 공통 공개키: Y = Y₁ · Y₂ · … · Yₙ mod p = g^(s₁+s₂+…+sₙ)
 *   - 개인키: x = s₁ + s₂ + … + sₙ mod (p-1)  ← 아무도 혼자 모름
 *
 * [ElGamal 암호화] (AES 키 보호)
 *   - 랜덤 r 선택, c₁ = g^r mod p, c₂ = m · Y^r mod p
 *   - 암호문: (c1, c2)
 *
 * [부분 복호화]
 *   - 멤버 i: dᵢ = c₁^sᵢ mod p
 *
 * [AES 키 복원]
 *   - D = d₁ · d₂ · … · dₙ mod p = c₁^(s₁+…+sₙ) = c₁^x = g^(rx)
 *   - m = c₂ / D mod p
 *
 * ※ t-of-n 임계값은 DB 레이어에서 "t명 이상 수집 후 복원" 으로 구현.
 *    순수 암호 레이어는 "모든 참가자가 부분 복호화 기여" 구조 사용.
 *    (수업 범위 Shamir SSS 확장은 별도 주석으로 안내)
 *
 * 안전한 1024-bit 소수 p, 생성원 g 사용 (RFC 2409 Group 2)
 */

// ==================== 소수 / 생성원 (RFC 2409 1024-bit) ====================

// 1024-bit MODP Group (RFC 2409 Group 2)
const P_HEX =
  "FFFFFFFFFFFFFFFFC90FDAA22168C234C4C6628B80DC1CD1" +
  "29024E088A67CC74020BBEA63B139B22514A08798E3404DD" +
  "EF9519B3CD3A431B302B0A6DF25F14374FE1356D6D51C245" +
  "E485B576625E7EC6F44C42E9A637ED6B0BFF5CB6F406B7ED" +
  "EE386BFB5A899FA5AE9F24117C4B1FE649286651ECE65381" +
  "FFFFFFFFFFFFFFFF";

// 생성원 g = 2
const G_HEX = "02";

// ==================== BigInt 유틸 ====================

function hexToBigInt(hex: string): bigint {
  return BigInt("0x" + hex.replace(/\s/g, ""));
}

function bigIntToHex(n: bigint): string {
  let h = n.toString(16);
  if (h.length % 2 !== 0) h = "0" + h;
  return h;
}

function bigIntToBytes(n: bigint, byteLen: number): Uint8Array {
  const hex = n.toString(16).padStart(byteLen * 2, "0");
  const arr = new Uint8Array(byteLen);
  for (let i = 0; i < byteLen; i++) {
    arr[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return arr;
}

function bytesToBigInt(bytes: Uint8Array): bigint {
  return hexToBigInt(
    Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join(""),
  );
}

/** 모듈러 거듭제곱: base^exp mod m (빠른 지수법) */
function modpow(base: bigint, exp: bigint, mod: bigint): bigint {
  let result = 1n;
  base = base % mod;
  while (exp > 0n) {
    if (exp % 2n === 1n) result = (result * base) % mod;
    exp = exp >> 1n;
    base = (base * base) % mod;
  }
  return result;
}

/** 모듈러 역원: a^(-1) mod m (확장 유클리드) */
function modinv(a: bigint, m: bigint): bigint {
  let [old_r, r] = [a, m];
  let [old_s, s] = [1n, 0n];
  while (r !== 0n) {
    const q = old_r / r;
    [old_r, r] = [r, old_r - q * r];
    [old_s, s] = [s, old_s - q * s];
  }
  return ((old_s % m) + m) % m;
}

/** 안전한 랜덤 BigInt, [2, max-2] 범위 */
function randomBigInt(byteLen: number): bigint {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLen));
  return bytesToBigInt(bytes);
}

// ==================== 전역 파라미터 ====================

const P = hexToBigInt(P_HEX); // 소수 p
const G = hexToBigInt(G_HEX); // 생성원 g = 2
const Q = (P - 1n) / 2n; // 부분군 위수 (Sophie Germain)

// ==================== 타입 정의 ====================

export interface KeyShare {
  memberIndex: number;
  privateKeyShare: string; // sᵢ (hex) — 절대 서버 전송 금지
  publicKeyShare: string; // Yᵢ = g^sᵢ mod p (hex)
}

export interface DKGPublicKey {
  combinedPublicKey: string;
  memberPublicShares: string[];
}

export interface EncryptedFile {
  encryptedData: ArrayBuffer;
  iv: string; // AES-GCM IV (hex)
  encryptedAesKey: string; // JSON: { c1: hex, c2: hex }
}

export interface PartialDecryption {
  memberIndex: number;
  partialResult: string; // dᵢ = c₁^sᵢ mod p (hex)
}

// ==================== DKG ====================

/**
 * 로컬 키 조각 생성
 * sᵢ = random ∈ [1, q-1]
 * Yᵢ = g^sᵢ mod p
 */
export function generateLocalKeyShare(
  memberIndex: number,
  _totalMembers: number,
): KeyShare {
  // 128바이트 랜덤 → mod (q-1) + 1 으로 범위 제한
  const raw = randomBigInt(128);
  const si = (raw % (Q - 1n)) + 1n;

  const Yi = modpow(G, si, P);

  return {
    memberIndex,
    privateKeyShare: bigIntToHex(si),
    publicKeyShare: bigIntToHex(Yi),
  };
}

/**
 * 공통 공개키 결합
 * Y = Y₁ · Y₂ · … · Yₙ mod p
 */
export function combinePublicKeyShares(publicShares: string[]): string {
  let Y = 1n;
  for (const share of publicShares) {
    Y = (Y * hexToBigInt(share)) % P;
  }
  return bigIntToHex(Y);
}

// ==================== ElGamal 암호화 ====================

/**
 * AES 키(32바이트)를 ElGamal로 암호화
 *
 * m = AES 키를 BigInt로 변환 (< p 보장: 32바이트 < 128바이트 p)
 * r  = random ∈ [1, q-1]
 * c₁ = g^r mod p
 * c₂ = m · Y^r mod p
 */
function elgamalEncrypt(
  messageBytes: Uint8Array,
  publicKeyHex: string,
): { c1: string; c2: string } {
  const Y = hexToBigInt(publicKeyHex);
  const m = bytesToBigInt(messageBytes);

  const raw = randomBigInt(128);
  const r = (raw % (Q - 1n)) + 1n;

  const c1 = modpow(G, r, P);
  const c2 = (m * modpow(Y, r, P)) % P;

  return { c1: bigIntToHex(c1), c2: bigIntToHex(c2) };
}

/**
 * 파일 암호화
 * 1. AES-256-GCM 키 생성 → 파일 암호화
 * 2. AES 키를 ElGamal로 암호화
 */
export async function encryptFile(
  fileBuffer: ArrayBuffer,
  combinedPublicKey: string,
): Promise<EncryptedFile> {
  // AES 키 생성
  const aesKey = await crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt", "decrypt"],
  );

  const iv = crypto.getRandomValues(new Uint8Array(12));

  // 파일 AES-GCM 암호화
  const encryptedData = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    aesKey,
    fileBuffer,
  );

  // AES 키 추출 → ElGamal 암호화
  const rawAesKey = new Uint8Array(
    await crypto.subtle.exportKey("raw", aesKey),
  );
  const { c1, c2 } = elgamalEncrypt(rawAesKey, combinedPublicKey);

  return {
    encryptedData,
    iv: Array.from(iv)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join(""),
    encryptedAesKey: JSON.stringify({ c1, c2 }),
  };
}

// ==================== 부분 복호화 ====================

/**
 * 부분 복호화
 * dᵢ = c₁^sᵢ mod p
 *
 * 개인키 조각(sᵢ)은 브라우저 localStorage에서만 로드됨.
 * 서버에는 dᵢ(부분 결과)만 전송.
 */
export function computePartialDecryption(
  encryptedAesKey: string,
  myKeyShare: KeyShare,
): PartialDecryption {
  const { c1 } = JSON.parse(encryptedAesKey) as { c1: string; c2: string };
  const c1Big = hexToBigInt(c1);
  const si = hexToBigInt(myKeyShare.privateKeyShare);

  const di = modpow(c1Big, si, P);

  return {
    memberIndex: myKeyShare.memberIndex,
    partialResult: bigIntToHex(di),
  };
}

/**
 * 부분 복호화 결합 → AES 키 복원
 *
 * D = d₁ · d₂ · … · dₜ mod p
 * m = c₂ · D⁻¹ mod p
 *
 * ※ t-of-n 구조 확장:
 *   Shamir SSS 방식으로 확장하려면 각 부분 복호화에 Lagrange 계수를 곱해야 함.
 *   현재는 additive DKG + 전원 참여 방식. t<n 으로 줄이려면 SSS 키 분배 추가 필요.
 */
export function combinePartialDecryptions(
  partials: PartialDecryption[],
  encryptedAesKey: string,
  threshold: number,
): Uint8Array | null {
  if (partials.length < threshold) return null;

  const { c2 } = JSON.parse(encryptedAesKey) as { c1: string; c2: string };
  const c2Big = hexToBigInt(c2);

  // D = ∏ dᵢ mod p
  let D = 1n;
  for (const partial of partials) {
    D = (D * hexToBigInt(partial.partialResult)) % P;
  }

  // m = c₂ / D = c₂ · D⁻¹ mod p
  const Dinv = modinv(D, P);
  const m = (c2Big * Dinv) % P;

  // BigInt → 32바이트 AES 키
  return bigIntToBytes(m, 32);
}

// ==================== AES 복호화 ====================

/**
 * AES-256-GCM 파일 복호화
 */
export async function decryptFile(
  encryptedData: ArrayBuffer,
  ivHex: string,
  aesKeyBytes: Uint8Array,
): Promise<ArrayBuffer> {
  const ivArr = new Uint8Array(
    ivHex.match(/.{2}/g)!.map((b) => parseInt(b, 16)),
  );
  const iv = ivArr.buffer.slice(
    ivArr.byteOffset,
    ivArr.byteOffset + ivArr.byteLength,
  );

  const keyBuffer = aesKeyBytes.buffer.slice(
    aesKeyBytes.byteOffset,
    aesKeyBytes.byteOffset + aesKeyBytes.byteLength,
  ) as ArrayBuffer;

  const aesKey = await crypto.subtle.importKey(
    "raw",
    keyBuffer,
    { name: "AES-GCM" },
    false,
    ["decrypt"],
  );

  return await crypto.subtle.decrypt(
    { name: "AES-GCM", iv },
    aesKey,
    encryptedData,
  );
}
