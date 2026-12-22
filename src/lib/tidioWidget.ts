const PUBLIC_KEY = "zgjmgtihclv4xwxogycfvvjzuzidgwmr"; // public key, secret nahi

let setupPromise: Promise<any> | null = null;

function getApi() {
  return (window as any).tidioChatApi;
}

// Script load karo (agar theme ne pehle se load ki hai to dobara nahi) aur widget ko default me hide rakho
export function initTidio(): Promise<any> {
  if (typeof window === "undefined") return Promise.resolve(null);
  if (setupPromise) return setupPromise;

  setupPromise = new Promise((resolve, reject) => {
    const onReady = () => {
      const api = getApi();
      const hideAll = () => {
        api.hide();
        api.popUpHide?.();
      };
      hideAll();
      setTimeout(hideAll, 500); // Tidio kabhi kabhi ready ke baad popup dobara dikhata hai
      setTimeout(hideAll, 2000);
      api.on("close", hideAll); // user window band kare to bubble bhi gayab
      resolve(api);
    };

    const existing = getApi();
    if (existing?.readyEventWasFired) return onReady();

    document.addEventListener("tidioChat-ready", onReady, { once: true });

    if (!existing && !document.querySelector('script[src*="code.tidio.co"]')) {
      const s = document.createElement("script");
      s.src = `https://code.tidio.co/${PUBLIC_KEY}.js`;
      s.async = true;
      s.onerror = () => reject(new Error("Tidio failed to load"));
      document.body.appendChild(s);
    }
  });
  return setupPromise;
}

export async function openTidio(visitor?: { email?: string; name?: string }) {
  const api = await initTidio();
  if (!api) return;
  if (visitor?.email || visitor?.name) api.setVisitorData(visitor);
  api.show();
  api.open();
}