# PAPILIO Adaptive Web Retrieval

Node.js 22+ 기반 Chrome·Edge 공식 데이터 수집기입니다. MCP stdio 서버, `adaptive-web-retrieval` Skill, Node Runtime 어댑터를 제공합니다. 기존 PAPILIO 소스는 제공되지 않아 실제 Runtime·Agent 등록은 호스트에서 연결해야 합니다. Python을 사용하지 않습니다.

## 실행

```powershell
npm ci
npm test
npm run verify:sources
npm run collect -- chrome
npm run collect -- edge
```

`npm start`는 MCP stdio 전용입니다. 일반 CLI처럼 결과를 출력하지 않고 MCP 클라이언트 요청을 기다립니다. stdout에는 MCP 메시지만 출력합니다.

## MCP 연결

`examples/mcp.config.json`의 `mcpServers` 항목을 PAPILIO 호스트의 MCP 설정에 병합하세요. 경로는 현재 설치 위치의 `src/mcp-server.js` 절대 경로로 변경합니다. 호스트마다 설정 파일 위치와 형식은 다를 수 있습니다. 자동으로 사용자 설정을 변경하지 않습니다.

- `papilio_list_sources`: 소스와 전략 조회
- `papilio_collect_releases`: `{ "browser": "edge", "allowDynamic": false }` 또는 `{ "sourceIds": ["chrome-history"] }`

Skill 문서는 `skills/adaptive-web-retrieval/SKILL.md`입니다. 호스트의 Skill 경로에 해당 폴더를 등록합니다. Skill 문서 자체가 수집을 실행하거나 MCP 서버를 설치하지는 않습니다.

## Runtime과 Agent 연결

`src/runtime.js`의 `createAdaptiveWebRetrievalSkill(options)`는 `{ name, execute, listSources }`를 반환합니다. 기존 Runtime의 등록 API에 맞춰 `execute`를 연결하세요. `examples/runtime.js`에 실행 예제가 있습니다.

`agentInputs(collection)`는 Trend Collector용 사실, Impact Analyzer용 변경사항·릴리스, Tech Advisor용 변경사항·일정으로 나눕니다. 실패·오래된 소스는 `collectionIssues`로 전달하고 오래된 사실은 기본 Agent 입력에서 제외합니다. 실제 Agent를 호출하거나 프로젝트 영향도를 추측하지 않습니다.

주기 실행은 PAPILIO의 기존 스케줄러에서 `skill.execute()`를 호출하세요. 독립적으로 사용할 경우 Windows 작업 스케줄러에 `node`와 `src/cli.js`의 절대 경로, 선택 인자 `chrome`/`edge`를 등록할 수 있습니다. 이 프로젝트는 예약 작업을 자동 등록하지 않습니다.

## 소스와 범위

| ID | 공식 소스 | 기본 범위 / 전략 |
| --- | --- | --- |
| chrome-history | https://versionhistory.googleapis.com/v1/chrome/platforms/win64/channels/stable/versions/all/releases?pageSize=50 | win64 stable 최근 응답 50개 / API |
| chrome-schedule | https://chromiumdash.appspot.com/fetch_milestone_schedule | 기본 현재 milestone, beta·early-stable·stable / API |
| chrome-changes | https://chromereleases.googleblog.com/feeds/posts/default?alt=json&max-results=20 | 최근 게시물 20개에서 전체 버전 번호가 명시된 변경사항 / API |
| edge-products | https://edgeupdates.microsoft.com/api/products?view=enterprise | 공개 브라우저 제품 릴리스, updater·policy 제외 / API |
| edge-schedule | https://learn.microsoft.com/en-us/deployedge/microsoft-edge-release-schedule | 표의 채널별 일정 / Static DOM → Dynamic DOM |
| edge-changes | https://learn.microsoft.com/en-us/deployedge/microsoft-edge-relnote-stable-channel | 현재 문서의 버전별 변경사항 / Static DOM → Dynamic DOM |

전체 과거 이력 아카이브는 아닙니다. Chrome history의 `nextPageToken`은 응답에 보존하며 자동 전체 페이지 순회는 하지 않습니다. 채널·플랫폼 범위가 서로 다르므로 milestone만으로 변경사항과 배포 기록을 무조건 결합하면 안 됩니다. 공식 일정 API는 변경 가능한 비계약 엔드포인트일 수 있으므로 실제 소스 검증을 주기적으로 실행하세요.

## 원문·오류·확장

원문 JSON/HTML, 응답 URL·상태·헤더, 수집 시각, SHA-256, 파서 버전, JSON 경로 또는 DOM 위치를 보존합니다. SHA-256은 저장 원문의 동일성 확인용이며 출처 서명은 아닙니다. 기본 저장 위치는 이 저장소 내부 `.papilio-data/`입니다. 필요하면 `PAPILIO_DATA_DIR`로 변경할 수 있습니다.

HTTP 429·5xx·네트워크 오류는 최대 두 번 재시도합니다. 요청은 20초 제한, 응답은 8 MiB 제한이며 HTTP 리디렉션을 허용하지 않습니다. DOM/스키마 변경·빈 결과·필수 값 누락은 성공으로 처리하지 않습니다. 파싱 실패 원문도 남기고, 마지막 정상 결과가 있으면 원래 수집 시각과 함께 `stale`로 반환합니다. 상태는 `ok`, `partial`, `failed`이며 개별 소스는 `stale`도 가능합니다. CLI는 `ok` 이외에 종료 코드 1을 반환합니다.

소스를 확장하려면 `src/registry.js`에 신뢰할 수 있는 공식 HTTPS URL과 전략·파서 ID를 추가하고 `src/parsers.js`에 파서를 등록합니다. 기존 파서를 쓰는 소스는 Registry 항목만 추가할 수 있습니다. MCP는 임의 URL이나 파일 경로를 입력받지 않습니다. Registry 파일 수정은 신뢰된 운영자 작업이며 범용 SSRF 차단 라이브러리를 제공하지는 않습니다.

## Dynamic DOM

Playwright는 개발 의존성으로 포함됩니다. 기본 수집은 브라우저를 실행하지 않습니다. `allowDynamic: true`일 때 정적 파싱 실패 후 실행합니다. 별도의 Chromium을 설치하려면 `npx playwright install chromium`을 사용하거나 설치된 Edge·Chrome을 `PAPILIO_BROWSER_CHANNEL=msedge` 또는 `chrome`으로 지정합니다. 브라우저 설치는 이 작업에서 수행하지 않았습니다.

렌더링은 새 임시 브라우저 세션으로 실행하며 로그인 프로필을 사용하지 않습니다. 소스 호스트와 Registry의 `assetHosts` 외 네트워크 요청을 차단합니다. 새 동적 소스는 필요한 스크립트 호스트를 명시해야 합니다. 현재 환경에서 Edge 직접 실행은 Crashpad/프로세스 오류로 실패했습니다. 전략 전환은 주입한 렌더러로 테스트했고 실제 브라우저 전체 경로는 배포 환경에서 추가 확인해야 합니다.

## 검증

`npm test`는 MCP 공식 클라이언트의 stdio 연결, 도구 조회·호출, 원문 해시, 상태 전환, 동적 대체, 파서 예외, HTTP 재시도·크기 제한과 Runtime 어댑터를 검사합니다. 인터넷을 사용하지 않습니다. `npm run verify:sources`는 6개 공식 소스에 실제 요청하고 `outputs/source-verification.json`에 결과를 기록합니다. 원문은 `work/live-verification/`에 보존합니다. 실제 검증 기록과 샘플은 최신 실행 시점의 결과이며 미래의 소스 호환성을 보장하지 않습니다.
