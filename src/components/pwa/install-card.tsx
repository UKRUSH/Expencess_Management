"use client";

import { Download, Share, SquarePlus } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

/**
 * "Install on your phone" (spec §8): a real install button only where the
 * browser supports it (Chrome/Edge on Android and desktop), plus manual steps
 * for Android and iPhone. Nothing is promised that the browser can't do.
 */
export function InstallCard() {
  const [prompt, setPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read the display mode once on the client
    setInstalled(window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true);
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPrompt(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setInstalled(true);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (installed) {
    return <p className="text-sm text-muted-foreground">Clergy Ledger is installed on this device.</p>;
  }
  return (
    <div className="flex flex-col gap-4 text-sm">
      {prompt ? (
        <Button className="self-start" onClick={async () => {
          await prompt.prompt();
          const { outcome } = await prompt.userChoice;
          if (outcome === "accepted") setInstalled(true);
          setPrompt(null);
        }}>
          <Download aria-hidden="true" />
          Install app
        </Button>
      ) : null}
      <div>
        <p className="font-semibold">Android (Chrome)</p>
        <p className="text-muted-foreground">Open the ⋮ menu, then choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.</p>
      </div>
      <div>
        <p className="font-semibold">iPhone or iPad (Safari)</p>
        <p className="text-muted-foreground">
          Tap <Share className="inline size-4 align-text-bottom" aria-label="Share" /> Share, then{" "}
          <SquarePlus className="inline size-4 align-text-bottom" aria-hidden="true" /> <strong>Add to Home Screen</strong>.
        </p>
      </div>
      <p className="text-muted-foreground">
        The installed app still needs the internet: your records are never stored on the device.
      </p>
    </div>
  );
}
