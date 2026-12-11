const openButton = document.querySelector('#open-app');
const copyButton = document.querySelector('#copy-url');
const quitButton = document.querySelector('#quit');
const status = document.querySelector('#status');

openButton.addEventListener('click', async () => {
  try {
    await window.easyMusicDesktop.openApp();
    status.textContent = 'Opened EasyMusic in your browser.';
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : 'Could not open your browser.';
  }
});

copyButton.addEventListener('click', async () => {
  try {
    await window.easyMusicDesktop.copyUrl();
    status.textContent = 'Local app address copied.';
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : 'Could not copy the address.';
  }
});

quitButton.addEventListener('click', () => {
  void window.easyMusicDesktop.quit();
});
