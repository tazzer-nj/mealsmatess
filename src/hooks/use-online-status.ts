import { useEffect, useState } from "react";

function readOnlineStatus(): boolean {
  // Node exposes a navigator object without onLine, so treat only an explicit
  // false as offline. This keeps SSR markup identical to the first client render.
  return typeof navigator === "undefined" || navigator.onLine !== false;
}

export function useOnlineStatus() {
  const [online, setOnline] = useState(readOnlineStatus);

  useEffect(() => {
    const update = () => setOnline(readOnlineStatus());
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  return online;
}
