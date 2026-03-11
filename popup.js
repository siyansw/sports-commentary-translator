// Popup — minimal capture trigger
// The popup opens via the action icon click, which "invokes" the extension
// for activeTab/tabCapture purposes. The "Start" button click then:
// 1. Calls tabCapture.getMediaStreamId() (works because extension is invoked)
// 2. Sends streamId to background to start capture
// 3. Opens the side panel for results display

const tabInfo = document.getElementById('tabInfo');
const startBtn = document.getElementById('startBtn');
const status = document.getElementById('status');

let currentTab = null;

// Show current tab info
chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
  currentTab = tab;
  if (tab) {
    tabInfo.textContent = tab.title || tab.url || 'Current tab';
  } else {
    tabInfo.textContent = 'No active tab';
    startBtn.disabled = true;
  }
});

startBtn.addEventListener('click', async () => {
  if (!currentTab) return;

  startBtn.disabled = true;
  status.textContent = 'Capturing tab audio...';
  status.className = 'status';

  try {
    // Step 1: Get stream ID — this works because the popup opening
    // counts as the extension being "invoked" for the active tab.
    const streamId = await chrome.tabCapture.getMediaStreamId({
      targetTabId: currentTab.id,
    });

    // Step 2: Store streamId for the background/side panel to use
    await chrome.storage.session.set({
      capturedStreamId: streamId,
      capturedTabId: currentTab.id,
    });

    // Step 3: Tell background to start capture with this streamId
    const response = await chrome.runtime.sendMessage({
      target: 'background',
      type: 'START_CAPTURE',
      streamId,
    });

    if (response && response.success) {
      status.textContent = 'Capturing! Opening side panel...';
      status.className = 'status success';

      // Step 4: Open the side panel (button click is a valid user gesture)
      try {
        await chrome.sidePanel.open({ windowId: currentTab.windowId });
      } catch (err) {
        // Side panel may already be open, or open() not supported
        status.textContent = 'Capturing! Open the side panel to see translations.';
      }

      // Close the popup after a brief delay
      setTimeout(() => window.close(), 500);
    } else {
      status.textContent = response?.error || 'Failed to start capture';
      status.className = 'status error';
      startBtn.disabled = false;
    }
  } catch (err) {
    status.textContent = err.message;
    status.className = 'status error';
    startBtn.disabled = false;
  }
});
