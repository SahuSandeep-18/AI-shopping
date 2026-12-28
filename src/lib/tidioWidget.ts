const PUBLIC_KEY = "zgjmgtihclv4xwxogycfvvjzuzidgwmr";

type TidioApi = {
  hide: () => void;
  show: () => void;
  open: () => void;
  on: (event: string, cb: (d: any) => void) => void;
  messageFromVisitor: (text: string) => void;
  setVisitorData: (data: Record<string, string>) => void;
  popUpHide?: () => void;
};

declare global {
  interface Window {
    tidioChatApi?: TidioApi;
  }
}

let setupPromise: Promise<TidioApi> | null = null;
let operatorListenerAdded = false;
const listeners = new Set<(text: string) => void>();

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function initTidio(): Promise<TidioApi> {
  if (typeof window === "undefined") return Promise.reject(new Error("no window"));
  if (setupPromise) return setupPromise;

  setupPromise = new Promise<TidioApi>((resolve) => {
    const onReady = () => {
      const api = window.tidioChatApi!;
      const hideAll = () => {
        api.hide();
        api.popUpHide?.();
      };
      hideAll();
      setTimeout(hideAll, 500);
      setTimeout(hideAll, 2000);

      if (!operatorListenerAdded) {
        operatorListenerAdded = true;
        api.on("messageFromOperator", (d: any) => {
          if (!d || d.fromBot || d.message === "preChat") return;
          listeners.forEach((fn) => fn(String(d.message)));
          hideAll();
        });
      }
      resolve(api);
    };

    if (window.tidioChatApi) {
      onReady();
    } else {
      document.addEventListener("tidioChat-ready", onReady, { once: true });
      if (!document.querySelector('script[src*="code.tidio.co"]')) {
        const s = document.createElement("script");
        s.src = `//code.tidio.co/${PUBLIC_KEY}.js`;
        s.async = true;
        document.body.appendChild(s);
      }
    }
  });

  return setupPromise;
}

export async function setTeamVisitor(visitor: Record<string, string>) {
  const api = await initTidio();
  api.setVisitorData(visitor);
  api.hide();
}

export async function sendToTeam(text: string, visitor?: Record<string, string>) {
  const api = await initTidio();
  if (visitor) {
    api.setVisitorData(visitor);
    await wait(300);
  }
  api.hide();
  api.messageFromVisitor(text);
  setTimeout(() => api.hide(), 300);
  setTimeout(() => api.hide(), 1500);
}

export function subscribeTeam(cb: (text: string) => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}