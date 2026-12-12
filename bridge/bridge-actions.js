
// Shared read for partner sites: public network directory only.
import { PEERS } from "../peers.js";

class BridgeActions {
  static CALLERS = [
  "https://sunrise-center-desk.github.io",
  "https://little-acorns-desk.github.io",
  "https://northside-headstart-desk.github.io"
];

  static registerActions(actions) {
    actions.register({
      name: "get_network_info",
      description: "List the providers in the First Opening demo network and their desk origins. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.CALLERS,
      inputSchema: { type: "object", additionalProperties: false, properties: {} },
      execute: () => ({ ok: true, network: "First Opening demo network",
        providers: PEERS.providers.map((p) => ({ name: p.name, network: p.network, origin: p.origin })) }),
    });
  }
}
export const registerActions = BridgeActions.registerActions;
