# JUST FSAE 통합관리시스템

전북대학교 Formula Student 팀 JUST의 웹 작업공간입니다. 인스펙션, 주행 기록, 연료 전략, 부품·예산, 회계, 댐퍼, 라디에이터와 차량 해석을 제공합니다.

- [운영 사이트](https://cksdud3638-bit.github.io/JUST-FSAE/)
- [팀 로그인 및 Firebase 운영 설정](docs/authentication-setup.md)
- [JVDS 사용법](simulator/README.md)
- [JVDS 공학 모델과 검증](docs/jvds-engineering.md)

## 로컬 실행

Node.js 20 이상에서 저장소 루트 기준으로 실행합니다.

```sh
node tests/serve.cjs
```

[통합관리시스템](http://127.0.0.1:8765/JUST-FSAE/)의 **7 차량 해석** 메뉴를 열거나 [JVDS](http://127.0.0.1:8765/JUST-FSAE/simulator/)로 이동합니다. 일반 로컬 경로는 설정된 Firebase 프로젝트를 사용합니다. 운영 데이터를 건드리지 않는 테스트는 아래 자동화된 브라우저 검증 경로를 사용합니다.

```sh
node --test tests/*.test.cjs tests/*.test.mjs
node tests/jvds-browser.cjs
```

브라우저 검증에는 실행 환경의 Playwright 및 Chromium이 필요합니다. Playwright가 기본 Chromium을 찾지 못하면 설치된 실행 파일을 `JVDS_CHROMIUM`에 지정합니다. 네트워크 환경에 따라 기존 대시보드용 Chart.js 4.4.0 파일을 `JVDS_CHART_SCRIPT`로 지정할 수 있습니다. 브라우저 검증은 Firebase 대신 테스트 응답을 사용합니다.

## GitHub Pages

현재 저장소의 Pages 배포 방식에 맞춰 저장소 루트의 정적 파일을 제공합니다. 빌드 산출물과 추가 백엔드가 필요 없습니다. 배포 브랜치로 병합한 뒤 예상 접속 경로는 `/JUST-FSAE/simulator/`입니다. 배포 전 현재 Pages 게시 브랜치와 폴더 및 Firebase Authorized Domains를 운영 설정에서 확인하세요.

- [GitHub Pages 게시 소스 설정](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
