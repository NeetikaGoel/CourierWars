import { iconSvg } from "./Icons";

// what each side should know before a match: shown in the home setup column and on the loading screen
export const ROLE_BRIEF: Record<string, { title: string; items: [string, string][] }> = {
  courier: {
    title: "Courier briefing",
    items: [
      ["flag", "Ride to the red flag before the timer ends; the yellow arrow points the way."],
      ["heart", "Red lights and moving barriers cost a life. Jams slow you, blocks close the road."],
      ["bolt", "Q speed boost, W shield, E reveal the safest route around hurdles."],
    ],
  },
  saboteur: {
    title: "Saboteur briefing",
    items: [
      ["radar", "The radar pings the Courier's position every few seconds; read where they are heading."],
      ["target", "Pick a hurdle with 1-5 and drop it on the road ahead of the Courier."],
      ["bolt", "Energy refills over time. Spend it, but keep enough for the final stretch."],
    ],
  },
  any: {
    title: "Any role",
    items: [
      ["shuffle", "You get whichever side the queue needs, so matches start sooner."],
      ["flag", "Courier: reach the flag before time runs out, without losing every life."],
      ["radar", "Saboteur: follow the radar and block the Courier's route with hurdles."],
    ],
  },
};

export function roleBriefGet(role: string | null | undefined): { title: string; items: [string, string][] } {
  return ROLE_BRIEF[role ?? ""] ?? ROLE_BRIEF.any;
}

// the texts are fixed strings above, so no escaping is needed
export function roleBriefItemsHtml(role: string | null | undefined): string {
  return roleBriefGet(role).items.map(([icon, text]) => `<li>${iconSvg(icon)}<span>${text}</span></li>`).join("");
}
