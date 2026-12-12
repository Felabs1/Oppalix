// The page's one link to our maker (maker-link.ts), started the first time a component asks for it. It
// checks again on the link's own schedule, and at once when the browser comes back online or the tab is
// shown again, since a sleeping laptop or a hidden tab is when a WebSocket is most likely to have dropped.
import { useSyncExternalStore } from "react";
import { connectToMaker, isMakerPeer } from "./maker.ts";
import { type LinkStatus, MakerLink } from "./maker-link.ts";
import { startNode } from "./node.ts";

let link: MakerLink | undefined;

function pageLink(): MakerLink {
  if (link) return link;
  const started = new MakerLink({
    isMakerPeer: async () => isMakerPeer(await startNode()),
    connect: async () => connectToMaker(await startNode()),
  });
  const loop = () => started.check().then(() => setTimeout(loop, started.nextCheckInMs()));
  loop();
  window.addEventListener("online", () => started.check());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") started.check();
  });
  link = started;
  return started;
}

/** Whether the maker is connected right now; the component updates when that changes. */
export function useMakerLink(): LinkStatus {
  const current = pageLink();
  return useSyncExternalStore(current.subscribe, current.getStatus);
}
