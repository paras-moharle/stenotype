# UI overhaul plan

StenoType should make the next practice action obvious and give a stenography student an uncluttered place to transcribe, read and review. Administrator actions use the same visual vocabulary with a denser table layout.

## Rendered audit

Chromium rendered 15 public, student and admin states at 360, 390, 768, 1024, 1440, 2560 and 3840 px. The 105 route/width observations showed no document-level horizontal overflow. Dark snapshots complemented light snapshots. A WCAG-tagged axe audit at 390 px reported invalid term/description grouping on Profile, and the fixed rendered grouping passed its focused checks. The automated findings do not certify every transient dialog or assistive-technology behavior.

Existing screenshots and a proposed typing/review concept are in /tmp/stenotype-overhaul/screens. Start with home-1440.png, login-390.png, student-typing-390.png, student-dictations-1440.png, admin-1440.png, admin-students-390.png and direction.png. All account and record labels are synthetic.

Use Impeccable's audit, critique and refinement guidance to prioritize task hierarchy, consistent typography, keyboard access, responsiveness and reduced clutter. Vercel's checklist applies to visible focus, meaningful labels, tabular numerals, touch targets and clear async feedback. The performance skill supports measuring actual readiness and reducing duplicate work. Its generic routing and shared-caching examples do not apply to protected App Router responses. [Audit](https://impeccable.style/docs/audit/) · [Critique](https://impeccable.style/docs/critique/) · [Polish](https://impeccable.style/docs/polish/) · [Vercel checklist](https://raw.githubusercontent.com/vercel-labs/agent-skills/main/skills/web-design-guidelines/references/command.md) · [Web performance guidance](https://github.com/secondsky/claude-skills/blob/main/plugins/web-performance-optimization/skills/web-performance-optimization/SKILL.md)

## Direction and approval criteria

Use monochrome reading surfaces with a muted forest accent for primary actions and navigation. Strengthen the heading/body scale and reserve monospace and tabular numerals for transcription and scores. Keep one primary work surface per task and retain the existing components and asset pipeline. A component-library migration has no measured benefit here.

| Surface | Proposed refinement |
| --- | --- |
| Logo, Home and About | Simplify the small icon while keeping the recognizable wordmark. Keep Free practice immediately accessible and explain account-specific features where useful. |
| Login and workspace shell | Clear pending, unavailable and denied states. Preserve native links and draft prompts. Retain visible labels on medium-width touch navigation rather than relying solely on icons. |
| Student and admin dashboards | Prioritize continuing practice, upcoming material and actionable statistics. Reduce equally weighted tiles and repetitive shortcuts. |
| Typing workspace | Put the passage closer to the top on phones with one compact settings area. Cap reading measure on wide laptops and TVs. Preserve caret, IME, timing, meaningful red/green/yellow feedback, scoring and blind mode. |
| Library, selector and Custom queue | Consistent searchable lists with explicit selection and ticket-loading feedback. Use bounded previews and predictable keyboard focus. |
| Results and detailed comparison | Exact typed text first. Keep attempted accuracy and passage coverage distinct. Offer detailed mistakes and a separate complete reference with neutral untouched text. Render older comparisons with their original scorer. |
| Forms, dialogs, tables and filters | Align sizing, dense table readability, mobile action placement, empty and error state patterns. Keep confirmation, conflict recovery and form focus semantics. |
| Profile and registered browsers | Display relevant account and device context beside actions. Improve command names and confirmation text while respecting owner and admin visibility. |

Compare approved visual directions at the seven widths, 200% zoom, keyboard-only, reduced motion and light/dark. Review focus and announcements in transient states and real Safari/mobile before claiming full coverage. Track screenshot diffs and browser click-to-usable after implementation. This checkpoint contains a visual proposal only.
