import { app } from './app-instance';

/**
 * Hands what was picked on the map over to the conversation.
 *
 * `ui/message` enters the conversation as if the user had typed it. It lets the user pick a place
 * on the map and follow up with "route me here" without reading coordinates back out.
 */
export async function sendToConversation(text: string): Promise<void> {
  await app.sendMessage({ role: 'user', content: [{ type: 'text', text }] });
}

/**
 * Wires up every "to conversation" button in the result list at once.
 *
 * The list is re-rendered via innerHTML each time, so instead of a listener per item we attach
 * one to the list and delegate. Each button holds the sentence to send in `data-send`
 * (render/result.ts).
 */
export function attachSendButtons(list: HTMLElement, onError: (message: string) => void): void {
  list.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;

    const button = target.closest<HTMLElement>('[data-send]');
    const text = button?.dataset.send;
    if (!button || !text) return;

    button.setAttribute('disabled', 'true');
    sendToConversation(text)
      .then(() => {
        button.textContent = '보냄';
      })
      .catch((error: unknown) => {
        button.removeAttribute('disabled');
        onError(error instanceof Error ? error.message : String(error));
      });
  });
}
