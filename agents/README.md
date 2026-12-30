# The two ElevenLabs agents

Tsuko's coaching runs in two agents in your own ElevenLabs workspace. Create the voice agent and optionally the referee in the ElevenLabs dashboard (Agents → New agent → Blank), with the settings below, then put their IDs in your environment (`ELEVENLABS_AGENT_ID`, `ELEVENLABS_REFEREE_AGENT_ID`).

## Voice agent

The one people talk to.

| Setting | Value |
| --- | --- |
| System prompt | [`voice-agent-prompt.md`](voice-agent-prompt.md) |
| First message | Hi, I'm Tsuko. Tell me about a business idea you're weighing, and we'll leave with one small step you can actually test. Keep it fictional or public, so no names or business secrets. What's on your mind? |
| Language | English, with a Dutch (`nl`) language preset if you want Dutch calls (see below) |
| LLM | Choose a fast model available in your workspace; Gemini Flash at temperature 0.4 is a starting point. Disclose the exact provider in your privacy policy. |
| Voice | Any calm, conversational voice you have rights to use |
| TTS model | Eleven v3 or later (v3+ reads the `[warmly]`-style delivery cues; older models may speak them) |
| Max duration | 600 seconds (the app's call timer assumes ten minutes) |
| Turn taking | Eagerness patient, turn timeout 15 s, speculative turns off |
| Built-in tools | End call, Language detection, Skip turn |
| Security → Authentication | On. The server issues signed URLs; never share a public link |
| Security → Overrides | Allow **Language** and **Text only**, nothing else |
| Privacy | Enable zero retention and disable audio recording where available; disclose actual settings and retention. |
| Call limits | Concurrency and daily limit matched to your app limits, bursting off |

Dutch preset (optional): first message "Hallo, ik ben Tsuko. Vertel me over een zakelijk idee waar je over twijfelt, dan sluiten we af met één kleine stap die je echt kunt testen. Houd het fictief of openbaar, dus geen namen of bedrijfsgeheimen. Wat houdt je bezig?"

## Referee agent

Silent and text-only. It reads the transcript and lights the four marks. Optional: without it, calls run without marks.

| Setting | Value |
| --- | --- |
| System prompt | [`referee-prompt.md`](referee-prompt.md) |
| First message | Empty |
| Conversation | Text only |
| LLM | A fast model at temperature 0; disclose the exact provider |
| Security → Authentication | On |
| Security → Overrides | Allow **Text only**, nothing else |
| Privacy | Enable zero retention and disable audio recording where available; disclose actual settings and retention. |

## Pinning a version (optional)

`ELEVENLABS_BRANCH_ID` and `ELEVENLABS_VERSION_ID` pin the voice agent to one branch and version, so an edit in the dashboard doesn't change live calls until you move the pin. Leave both empty to use the agent's current main version.
