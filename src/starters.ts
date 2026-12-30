export type Starter = { title: string; subtitle: string; prompt: string };

export const examples: readonly Starter[] = [
  {
    title: 'Pressure-test an idea',
    subtitle: 'Find the question you haven’t asked.',
    prompt:
      'A fictional business wants to launch a new service. Help me find the weakest assumption.',
  },
  {
    title: 'Spot the blind spots',
    subtitle: 'Useful ambition. Fewer expensive surprises.',
    prompt:
      'A fictional team wants to upload customer records into a public AI tool. Challenge that approach.',
  },
  {
    title: 'Make the next move',
    subtitle: 'Turn a broad ambition into a small test.',
    prompt:
      'A fictional team wants to test a new sales channel. Help me design a small experiment.',
  },
];

// Fictional challenges to deal when someone wants a case to test. Each one has a weak spot worth finding.
export const deck: readonly Starter[] = [
  {
    title: 'The new market',
    subtitle: 'A new audience. The same product?',
    prompt:
      'A fictional company wants to expand into a new market. Challenge the assumption that demand will be the same.',
  },
  {
    title: 'The launch bet',
    subtitle: 'A big launch before the first customer.',
    prompt:
      'A fictional founder wants to build a full product before testing demand. Help me find a smaller first experiment.',
  },
  {
    title: 'The always-on sales rep',
    subtitle: 'Every email answered. By whom?',
    prompt:
      'A fictional startup wants an AI agent to answer every sales email on its own. Find the weakest assumption.',
  },
  {
    title: 'The meeting machine',
    subtitle: 'Notes for everyone, instantly.',
    prompt:
      'A fictional team wants AI to summarise every meeting and send the notes to all attendees. What could go wrong?',
  },
  {
    title: 'The review responder',
    subtitle: 'A reply to every review within the hour.',
    prompt:
      'A fictional restaurant wants AI to reply to every online review within an hour. Help me design a safe first test.',
  },
  {
    title: 'The support shortcut',
    subtitle: 'First-line support, fully automated.',
    prompt:
      'A fictional software company wants a chatbot to handle all first-line support. Challenge that plan.',
  },
  {
    title: 'The policy explainer',
    subtitle: 'Staff questions, answered by a bot.',
    prompt:
      'A fictional company wants a chatbot that answers staff questions about its policies. Where would it break?',
  },
  {
    title: 'The grant writer',
    subtitle: 'Applications drafted in minutes.',
    prompt:
      'A fictional charity wants AI to draft its grant applications. Help me find a small experiment.',
  },
  {
    title: 'The instant translation',
    subtitle: 'A whole website, no human review.',
    prompt:
      'A fictional brand wants to translate its whole website with AI and skip human review. Push back.',
  },
  {
    title: 'The board update',
    subtitle: 'Last quarter’s numbers, written up.',
    prompt:
      'A fictional founder wants AI to turn last quarter’s numbers into a board update. Keep me honest.',
  },
  {
    title: 'The pricing helper',
    subtitle: 'Prices set from competitors’ sites.',
    prompt:
      'A fictional webshop wants AI to suggest prices from competitors’ public websites. What’s the weak spot?',
  },
  {
    title: 'The onboarding buddy',
    subtitle: 'Answers for every new joiner.',
    prompt:
      'A fictional firm wants an AI assistant to answer new joiners’ questions in their first month. Pressure-test it.',
  },
  {
    title: 'The social post engine',
    subtitle: 'A month of posts in one go.',
    prompt:
      'A fictional gym wants AI to write a month of social posts in one go. Help me test it small first.',
  },
  {
    title: 'The applicant shortlist',
    subtitle: 'A shortlist without the reading.',
    prompt: 'A fictional company wants AI to shortlist job applicants. Challenge that approach.',
  },
];

/** Deals a challenge from the deck, never the one already on the table. */
export function deal(current: Starter | null, random = Math.random) {
  const choices = deck.filter(card => card !== current);
  return choices[Math.min(choices.length - 1, Math.floor(random() * choices.length))];
}
