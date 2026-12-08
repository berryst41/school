// 도구 모음의 아이콘을 누르면 옆 창(사이드 패널)이 열리게 한다.
const openOnClick = () => chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
openOnClick();
chrome.runtime.onInstalled.addListener(openOnClick);
chrome.runtime.onStartup.addListener(openOnClick);
