# 증강 윷놀이 v0.4.3 — Render 배포 가이드

이 파일은 기존 `v0.4.3` 플레이 코드를 유지하면서 **Render Web Service** 배포를 위한 설정을 추가한 것입니다.

## 1. GitHub에 올리기

1. GitHub에서 새 저장소(예: `augmented-yutnori`)를 만듭니다.
2. `augment_yutnori_render` 폴더 **안의 파일 전체**를 저장소의 최상위 경로에 올립니다. (`server.js`, `package.json`, `render.yaml`이 GitHub 첫 화면에 나란히 보여야 해요.)
3. `rooms.json`, `rooms.json.tmp`, `node_modules`는 올리지 않습니다 (`.gitignore`에 제외 설정됨).

파일을 브라우저에서 한 번에 올리기 어려우면 GitHub Desktop 또는 Git을 사용하세요.

```powershell
cd "폴더경로\augment_yutnori_render"
git init
git add .
git commit -m "Deploy augmented yutnori v0.4.3"
git branch -M main
git remote add origin https://github.com/깃허브아이디/저장소이름.git
git push -u origin main
```

## 2. Render에 배포하기

[Render 대시보드](https://dashboard.render.com/)에서 **New → Blueprint**를 선택하고 GitHub 저장소를 연결합니다.
저장소 최상위의 `render.yaml`을 읽어 다음 설정으로 Web Service를 생성합니다.

- Runtime: Node
- Region: Singapore
- Instance type: Free
- Build command: `npm install --omit=dev`
- Start command: `npm start`
- Health check: `/api/health`

또는 **New → Web Service**로 직접 만들고 위 항목을 수동 입력해도 됩니다. `Root Directory`는 **비워두세요**(파일을 저장소 최상위에 업로드했다는 전제).

Render가 `Live` 상태가 되면 발급된 `https://...onrender.com` 주소를 열면 됩니다. 방장이 방을 만들고, 친구들에게 **같은 사이트 주소 + 방 코드**를 알려주면 됩니다.

## 3. 정상 배포 확인

- 홈: `https://...onrender.com/`
- 서버 상태: `https://...onrender.com/api/health`
  - 정상 예시: `{"ok":true,"rooms":0,"version":"0.4.3"}`
- 게임에 들어가 2개 브라우저에서 닉네임을 다르게 입력하고 같은 방 코드를 이용해 접속해 봅니다.

## 4. 무료 플랜에서 주의할 점

- 무료 Web Service는 일정 시간 요청이 없으면 절전 상태가 되어 다음 접속에 시간이 더 걸릴 수 있어요.
- 이 게임의 방 기록은 현재 `rooms.json`이라는 **서버 로컬 파일**에 저장됩니다. Render 무료 인스턴스의 재시작/재배포/절전 후 방·진행 상황이 유실될 수 있습니다. 이는 버그가 아니라 **영구 DB가 아직 연결되지 않은 한계**입니다.
- 장시간 진행 중인 방의 안정성까지 보장하려면 Render 외부 DB 또는 유료 영구 디스크에 맞게 저장 코드를 추가해야 합니다.
- 하나의 Web Service 인스턴스로 시작하는 구성이며, 인스턴스를 여러 개로 늘릴 경우 현재 메모리 내 방 정보가 공유되지 않으므로 별도의 DB/동기화 계층이 필요합니다.
- `start-windows.bat`는 로컬용이며 Render에서는 실행하지 않습니다.

## 5. 기존 버전과의 차이

- 게임 규칙, 증강 73종, 십이지신 12종, 말판/애니메이션 유지
- `render.yaml`, `.node-version`, `.gitignore`, 배포 가이드 추가
- 기존 `server.js`가 이미 Render의 `PORT` 환경변수 및 `0.0.0.0` 리슨을 지원합니다.

문제가 생기면 Render의 **Logs**에서 오류 메시지를 확인하세요.


## Compact upload build

This edition combines the 74 augment icons into `public/assets/augment-atlas.webp`.
Upload the **contents** of this directory to the root of your GitHub repository
(keep `public/index.html` inside the `public/` directory). Do not upload the ZIP as a file.
All gameplay rules and the 12 zodiac character images are unchanged.
