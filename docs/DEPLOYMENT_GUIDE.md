# ThreadScout AI 실전 배포 및 표면 분리 가이드 (`Option B`)

외부 API 키(Threads / 쿠팡 Open API / 유료 LLM)나 월 고정 서버 비용 없이도 **수동 제휴 링크(네이버 쇼핑커넥트·쿠팡 파트너스) + 단일 포스트 본문 복사 + `/showcase` 공개 검증 아카이브**를 안전하게 외부에 공개할 수 있는 세 가지 표준 배포 구성을 안내합니다.

---

## 0. 추천 방식 0 (가장 간편 · 내 PC 전원 무관 `₩0`) — 무서버 정적 `/showcase` 번들 배포

내 PC나 터널을 24시간 켜 둘 필요 없이, 운영자 스튜디오(`127.0.0.1:4173`)에서 승인한 쇼케이스만 **정적 `.zip` 번들**로 뽑아 **Cloudflare Pages · Netlify Drop · GitHub Pages**에 무료로 올리는 방식입니다.

1. 운영자 스튜디오(`http://127.0.0.1:4173/`) 상단의 **`백업·복원`** 버튼을 누릅니다.
2. **₩0 무서버 공개 쇼케이스 도메인 주소**에 배포할 `https://` 주소(예: `https://my-showcase.pages.dev` 또는 `https://username.github.io/repo`)를 입력하고 **`정적 쇼케이스 배포 번들(.zip) 저장`**을 클릭합니다.
   - 터미널 CLI에서도 동일하게 생성할 수 있습니다:
     ```powershell
     npm run export:showcase -- --origin=https://my-showcase.pages.dev --out=dist-showcase --zip=dist-showcase.zip
     ```
3. 다운로드된 `.zip` 파일을 Cloudflare Pages(`Upload assets`) 또는 Netlify Drop에 그대로 드래그해 업로드합니다(GitHub Pages는 `dist-showcase/` 폴더를 배포 브랜치 루트에 푸시).
4. **보안·만료 동작 경계:**
   - 정적 번들에는 운영자 화면(`/api/commands`, `/api/today`)이 아예 존재하지 않으며, 닫힌 9필드 `PublicShowcaseCard`·오프셋 `0` 대가성 고지·`1200×630` Open Graph 이미지·클라이언트 유효기간(`expiresAt`) 자동 철회 스크립트만 포함됩니다.
   - `_headers` 보안 헤더는 Cloudflare Pages·Netlify에서 코드로 강제되며, 커스텀 응답 헤더를 지원하지 않는 GitHub Pages에서는 `declared, not enforced`입니다(대신 모든 정적 HTML에 `<meta name="referrer" content="no-referrer" />`가 주입됩니다). 또한 정적 재배포 전 브라우저 방문자는 JS 만료 검사로 즉시 철회 화면을 보며, JS를 실행하지 않는 소셜 미리보기 크롤러는 다음 정적 재배포 시점에 갱신됩니다(`declared, not enforced` between static re-exports).

---

## 1. 표면 모드(`THREADSCOUT_SURFACE_MODE`) 3단계 요약

| 모드 | 허용 경로 | 쓰기 / DB 권한 | 용도 |
|---|---|---|---|
| `local_dev` | 전체 운영 스튜디오 + `/showcase` | 읽기·쓰기 (`127.0.0.1` 루프백 전용, DNS 리바인딩 차단) | 내 PC 단독 로컬 작업 |
| `public_showcase` | `/showcase`, `/showcase/:cardNumber`, `/api/showcase*`, `/healthz`, `/readyz`, `/api/health` (`/`는 `/showcase`로 `302` 이동) | **완전 읽기 전용 (`query_only = ON`)** — 운영자 HTML/JS(`403`), 변이 요청(`POST /api/commands` → `405`), 운영자 조회(`/api/today` → `404`) 물리적 비활성화 | **가장 안전한 외부 소비자 전용 공개 포트/컨테이너** |
| `combined` | 공개 `/showcase` + 토큰·세션 인증 보호된 운영자 스튜디오(`/`) | 운영자 인증 통과 시에만 읽기·쓰기 (`THREADSCOUT_OPERATOR_TOKEN` 16자 이상 필수, 미설정 시 `503` Fail-Closed) | 단일 도메인에서 외출 중 모바일 승인 + 소비자 쇼케이스 동시 운영 |

---

## 2. 추천 방식 A — 비용 `₩0` 듀얼 프로세스 분리 (내 PC 스튜디오 + 읽기 전용 공개 포트)

운영자 스튜디오는 내 PC(`127.0.0.1:4173`)에만 열어두고, 같은 SQLite WAL DB를 **읽기 전용(`public_showcase`)**으로 읽는 `4174`번 포트만 외부 터널(Cloudflare Tunnel 등)로 연결하는 가장 안전한 구조입니다.

```powershell
# 터미널 1 — 비공개 운영자 스튜디오 (내 PC 127.0.0.1:4173 전용)
npm start

# 터미널 2 — 외부 공개용 읽기 전용 쇼케이스 (포트 4174, 모든 운영자 API/파일 차단됨)
$env:PORT="4174"; npm run start:showcase
```

- 운영자 스튜디오에서 후보를 `승인`하는 즉시 SQLite WAL을 통해 `http://127.0.0.1:4174/showcase`에 `#001` 카드가 실시간 반영됩니다.
- 외부 터널(`cloudflared tunnel --url http://127.0.0.1:4174`)을 연결해도 외부 방문자는 `/api/commands`(`405`), `/api/today`(`404`), 운영자 정적 파일(`403`)에 접근 자체가 불가능합니다.

---

## 3. 추천 방식 B — 단일 Docker 컨테이너 배포 (`public_showcase` 또는 `combined`)

### 3.1 안전한 난수 운영자 토큰 생성 (16자 이상 필수)

```bash
node -e "console.log(require('node:crypto').randomBytes(24).toString('base64url'))"
```

### 3.2 컨테이너 빌드 및 실행 (`combined` 모드 예시)

```bash
docker build -t threadscout-ai .

docker run -d \
  --name threadscout \
  -p 4173:4173 \
  -v threadscout_data:/data \
  -e THREADSCOUT_SURFACE_MODE=combined \
  -e THREADSCOUT_OPERATOR_TOKEN="<위에서_생성한_24바이트_난수_토큰>" \
  -e THREADSCOUT_TRUST_PROXY=true \
  threadscout-ai
```

- 소비자는 로그인 없이 `https://your-domain.example/showcase` 및 `#001` 카드를 열람합니다.
- 운영자가 `https://your-domain.example/`에 접속하면 **운영자 스튜디오 잠금 해제 시트**가 뜨며, 토큰 입력 시 `HttpOnly; SameSite=Strict; Secure` 서명 쿠키 세션(기본 12시간)이 발급됩니다.
- 긴급 상황 시 `-e THREADSCOUT_GLOBAL_KILL_SWITCH=true`로 재시작하면 모든 변경 명령이 `503`으로 정지되고 `/showcase` 노출 카드가 즉시 비워집니다.
- 컨테이너 생존 프로브(`HEALTHCHECK` / Kubernetes `livenessProbe`)는 DB·디스크 I/O가 없는 `GET /healthz`에 연결하고, 리버스 프록시·로드밸런서 트래픽 준비 프로브(`readinessProbe`)는 저장소·인증 준비 상태를 점검하는 `GET /readyz`(또는 하위 호환 `GET /api/health`)에 연결합니다. 모든 응답에는 `x-trace-id` 상관 헤더가 포함되며, 서버 구조화 JSON 로그는 토큰·쿠키·시크릿·개인정보 패턴을 `[REDACTED]`로 자동 마스킹합니다.

### 3.3 무중단 정기 시크릿 교체(`Dual-Key`) 및 `S1` 유출 시 `0초` 즉시 폐기 절차

- **계획된 정기 교체 (세션 끊김 없는 유한 중첩 `<= 7일`):**
  1. 새 24바이트 난수 토큰·서명 키를 생성해 `THREADSCOUT_OPERATOR_TOKEN` / `THREADSCOUT_SESSION_SECRET`에 넣고, 직전 키는 `THREADSCOUT_OPERATOR_TOKEN_PREVIOUS` / `THREADSCOUT_SESSION_SECRET_PREVIOUS`로 옮깁니다.
  2. 유예 윈도(`THREADSCOUT_SECRET_ROTATION_WINDOW_SECONDS=86400` [코드 강제: `[sessionTtlSeconds, 604800]`초=최대 7일] 또는 컨테이너 재기동 무상태 절대 UTC 시각 `THREADSCOUT_SECRET_ROTATION_EXPIRES_AT=2026-12-24T00:00:00Z` [코드 강제: `<= 현재 + 7일`, 초기 설정 시 `>= sessionTtlSeconds` 여유 확보 권고는 `declared, not enforced`])를 함께 지정해 배포합니다.
  3. 유예 기간 동안 신규 로그인 쿠키는 **항상 새 `active` 키로만 서명**되며, 기존 로그인 쿠키와 구 Bearer 스크립트도 끊김 없이 통과합니다. 유예 시각이 지나면 재배포 전이라도 코드가 `*_PREVIOUS` 키를 자동 폐기(`401` + `/api/auth/session` 및 보호 경로에서 만료 쿠키 자동 삭제, 정상 운영자 IP 브루트포스 오차단 방지)하므로 이후 환경변수에서 `*_PREVIOUS`를 정리합니다.
- **`S1` 키 유출 사고 시 즉시 폐기 (`0초` 유예):**
  - 새 `THREADSCOUT_OPERATOR_TOKEN`(명시적 세션 서명 키를 사용 중이었다면 반드시 새 `THREADSCOUT_SESSION_SECRET`도 함께 교체하거나 비워 임시 CSPRNG 키로 전환)으로 교체하면서 `*_PREVIOUS`를 비우거나 `THREADSCOUT_EMERGENCY_REVOKE_PREVIOUS=true`(엄격 불리언 검증 — 오타 시 `503` fail-closed) 또는 `THREADSCOUT_SECRET_ROTATION_WINDOW_SECONDS=0`으로 기동하면 유출된 토큰과 기존 세션 쿠키가 **`0초` 만에 즉시 무효화**됩니다(정상 기동 중인 `combined` 서버에 한해 인프로세스 `server.rotateOperatorSecrets` 무재시작 교체도 지원). 인프로세스 교체 또는 `*_PREVIOUS` 환경변수가 남아 있는 동안 구 시크릿 원문은 로그(`[REDACTED]`) 및 읽기모델·백업 유출 차단 집합에 누적 유지되며, `*_PREVIOUS`를 완전히 삭제한 콜드 재기동 이후에는 헤더·쿠키·쿼리·민감 필드 패턴 마스킹이 적용됩니다.
