# 개발 참고 도구

현재 앱과 npm 테스트에서 호출하지 않는 개별 작업용 도구다. 회귀 검사 명령과 실행 조건은 [개발 안내](../README.md#로컬-개발)를 따른다.

- `build-english-detail-images.js`와 `convert-to-english.js`는 특정 상품의 로컬 원본 이미지와 글꼴에 의존한다.
- `scrape-idus.js`는 [소싱 후보 목록](../docs/product/sourcing-list.md)을 입력으로 사용한다. 외부 요청과 파일 저장을 수행하므로 일반 테스트에는 포함하지 않는다.
- `local/`은 Git에서 제외한다. 이 디렉터리의 자료와 이전 실험 코드는 앱 빌드나 팀 공용 절차에서 참조하지 않는다.
