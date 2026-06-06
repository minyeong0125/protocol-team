# 문턱암호 기반 공동 관리 금고

보안프로토콜 팀 프로젝트 — 92410756 박민영, 92410794 송미강

## 프로젝트 개요

단일 관리자의 권한 독점 및 키 탈취를 원천 차단하는 **문턱암호(Threshold Cryptography) 기반 공동 파일 관리 시스템**

- **t-of-n 구조**: 팀 생성 시 전체 인원 n과 복호화 임계값 t를 자유롭게 설정
- **분산 키 생성(DKG)**: 개인키 조각은 각 멤버의 브라우저에만 존재, 서버 미전송
- **이중 암호화**: AES-256-GCM (파일) + ElGamal (AES 키)
- **협력 복호화**: t명 이상이 부분 복호화에 참여해야만 원본 복원 가능

---

## 기술 스택

- **Frontend**: Next.js 14 (App Router), TypeScript, Tailwind CSS
- **Backend/DB**: Supabase (PostgreSQL, Auth, Storage, Realtime)
- **암호**: Web Crypto API (AES-256-GCM), 문턱 암호 브릿지 (`src/lib/crypto/bridge.ts`)

---

## 역할 분담

| 역할 | 담당 |
|------|------|
| 백엔드 서버, 인증, WebSocket 알림, DB 설계, 프론트엔드 UI | 송미강 (92410794) |
| SSS, DKG, ElGamal 부분 복호화, AES-256-GCM 암호 구현 | 박민영 (92410756) |

### 박민영 구현 필요 항목 (`src/lib/crypto/bridge.ts`)

```
TODO generateLocalKeyShare()      → 실제 Pedersen DKG / additive sharing
TODO combinePublicKeyShares()     → EC 점 덧셈 / 모듈러 곱셈으로 공통 공개키 도출
TODO elgamalEncryptAesKey()       → 실제 ElGamal 암호화
TODO computePartialDecryption()   → ElGamal 부분 복호화 연산
TODO combinePartialDecryptions()  → Lagrange 보간 / ElGamal 결합
```

---

## 프로젝트 구조

```
src/
├── app/
│   ├── login/page.tsx          # 로그인
│   ├── register/page.tsx       # 회원가입
│   ├── dashboard/page.tsx      # 메인 대시보드 (팀 목록, 알림)
│   ├── team/
│   │   ├── page.tsx            # 팀 생성/참여 (t, n 설정)
│   │   └── [teamId]/
│   │       ├── page.tsx        # 팀 상세 (파일 목록, 멤버 현황)
│   │       └── keygen/page.tsx # DKG 키 생성
│   ├── upload/[teamId]/page.tsx # 파일 암호화 업로드
│   └── decrypt/[requestId]/page.tsx # 복호화 요청/승인
├── lib/
│   ├── supabase.ts             # Supabase 클라이언트
│   └── crypto/
│       └── bridge.ts           # 문턱 암호 브릿지 (박민영 구현 필요)
└── types/index.ts              # 공통 타입 정의
```

---

## 실행 방법

### 1. Supabase 프로젝트 설정

1. [supabase.com](https://supabase.com) 에서 새 프로젝트 생성
2. **SQL Editor** → `supabase_schema.sql` 전체 내용 실행
3. **Storage** → `encrypted-files` 버킷 생성 (또는 SQL로 자동 생성됨)
4. **Authentication** → Email 인증 활성화

### 2. 환경 변수 설정

```bash
cp .env.local.example .env.local
```

`.env.local` 파일 수정:
```env
NEXT_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJhbGciOiJIUzI1NiIs...
```

Project URL과 anon key는 Supabase Dashboard → Settings → API 에서 확인

### 3. 의존성 설치 및 실행

```bash
npm install
npm run dev
```

http://localhost:3000 접속

---

## 사용 흐름

```
1. 회원가입/로그인

2. 팀 만들기
   - 전체 인원 n, 복호화 임계값 t 슬라이더로 설정
   - 6자리 초대 코드 자동 생성
   
3. 팀 참여 (다른 멤버)
   - 초대 코드 입력 → 자동으로 멤버 번호 배정

4. 키 생성 (DKG)
   - 각 멤버가 자신의 브라우저에서 개인키 조각 생성
   - 공개키 조각만 서버 업로드
   - 모든 멤버 완료 시 공통 공개키 도출

5. 파일 업로드
   - AES-256-GCM으로 파일 암호화
   - AES 키를 공통 공개키(ElGamal)로 암호화 후 저장

6. 복호화 요청
   - 팀원 한 명이 복호화 요청 → 나머지 팀원에게 알림
   - 각 멤버가 자신의 개인키 조각으로 부분 복호화 수행
   - t명 이상 승인 시 → 요청자가 AES 키 복원 후 파일 다운로드
```

---

## DB 스키마

| 테이블 | 설명 |
|--------|------|
| `profiles` | 유저 프로필 |
| `teams` | 팀 정보 (threshold, total_members) |
| `team_members` | 팀 멤버 (member_index, public_key_share) |
| `files` | 암호화된 파일 메타데이터 |
| `decrypt_requests` | 복호화 요청 |
| `decrypt_approvals` | 각 멤버의 부분 복호화 결과 |
"# protocol-team" 
