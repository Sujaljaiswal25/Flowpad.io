// All text of the /privacy page (U3.2). Every sentence is checked against the code; when the
// product changes, update this file in the same change.
//
// TODO(6.1): add account deletion ("Deleting your account removes everything at once")
// when the Danger zone exists.
// TODO(5.8): follow-up prompts will also send the labels of the involved elements to Gemini.
// TODO(launch): re-check the Gemini tier and Google's current terms before going public.
// TODO(launch): add a contact address, and how long the hosting keeps technical logs.

/** ISO date of the last change to this page. */
export const PRIVACY_LAST_UPDATED = "2026-11-09";

export interface PrivacySection {
  id: string;
  title: string;
  points: readonly string[];
}

export const PRIVACY_COPY = {
  title: "Privacy",
  lastUpdatedLabel: "Last updated",
  intro:
    "This page explains in plain language what we store, who can see it and where your data goes.",
  sections: [
    {
      id: "guests",
      title: "Drawing as a guest",
      points: [
        "Guest drawings are saved only in this browser's local storage.",
        "Our servers never receive your guest drawings and store nothing about guests.",
        "Clearing this site's data in your browser deletes a guest drawing.",
      ],
    },
    {
      id: "account",
      title: "Your account and canvases",
      points: [
        "For your account we store your name, your email address and your password. The password is kept only as a secure hash, never as plain text.",
        "For each canvas we store its title, its drawing, a small preview image, who has access and its share links.",
        "We count how many AI prompts you use each day, to apply the daily limit. We count prompts; we do not keep them.",
        "Canvases are stored until they are deleted. When the owner deletes a canvas, it is removed permanently for everyone. There is no trash and it cannot be restored.",
      ],
    },
    {
      id: "sharing",
      title: "Sharing",
      points: [
        "People you share a canvas with see your name, never your email address.",
        "Anyone who has a share link and an account can join the canvas with the link's role (Viewer or Editor). Someone who already has a higher role keeps it.",
        "The owner can remove members at any time.",
        "Turning off or resetting a link stops new people from joining with it. People who already joined keep access until the owner removes them.",
      ],
    },
    {
      id: "ai",
      title: "AI diagrams",
      points: [
        "When you use AI, your prompt text is sent to Google Gemini, together with our own fixed instructions, to generate the diagram. Nothing else from your account or your canvases is sent.",
        "We do not store or log your prompts.",
        "Do not put confidential or personal information in prompts.",
        "Google's terms for the Gemini API depend on how it is used. On the free tier, Google may use the content it receives to improve its products; paid terms differ.",
      ],
    },
    {
      id: "cookies",
      title: "Cookies",
      points: [
        "token keeps you signed in. It is httpOnly, so scripts on the page cannot read it, and it ends when you sign out or after 7 days.",
        "theme remembers your Light, Dark or System choice for one year.",
        "We use no other cookies.",
      ],
    },
    {
      id: "logs",
      title: "Technical logs",
      points: [
        "Our servers write technical logs, such as request paths, status codes and IP addresses, to keep the service running. Passwords, cookies, share links and prompts are never logged.",
      ],
    },
  ] satisfies PrivacySection[],
} as const;
