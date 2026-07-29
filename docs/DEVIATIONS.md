# Deviations from the requirements

Version 1.0 · Date: 2026-07-29 · Raised by: Nidha
Against: [messaging-app-requirements.md](messaging-app-requirements.md) v1.1 (Owner: Sahith)

Where the delivered software departs from a stated requirement, it is recorded here rather
than left for a reviewer to discover. Each entry states the requirement verbatim, what was
actually built, the consequence, and what compliance would cost — so the owner can accept
the deviation or reject it with the price known.

**This file does not amend the requirements.** §2 still says what it says. Nothing here is
approved until the requirements owner signs the entry off.

---

## D-01 — Frontend component library and form stack

**Status:** OPEN — awaiting decision from the requirements owner.

### The requirement

§2, Tech Stack (required), which prefaces itself: *"Use this stack exactly — it is a hard
requirement, not a suggestion, so keep implementation choices within it rather than
introducing alternatives."*

> - Tailwind CSS 3 + Radix UI / shadcn/ui components
> - react-hook-form + Zod for form validation

[BUILD_PLAN.md](BUILD_PLAN.md) restated the intent, listing the install line and describing
the Login/Register pages as "react-hook-form + zodResolver".

### What was actually built

- **Tailwind CSS 3: complied with.** Used throughout; 6 inline styles in the whole frontend.
- **Radix UI / shadcn/ui: not used.** Neither is installed. There is no `components/`
  directory. Interactive elements are hand-rolled — 43 native `<button>` elements, a
  hand-built menu, modal, and voice-scrubber slider.
- **react-hook-form + Zod on the frontend: not used.** Both are declared in
  `frontend/package.json` but imported nowhere. Forms use `useState` plus native HTML
  constraints — `AuthScreen.tsx` holds `name`/`email`/`password` in state, marks fields
  `required`, uses `type="email"`, and renders the server's error message.

Server-side validation is unaffected and fully compliant: every endpoint validates with Zod
through `middleware/validate.ts`.

### Why it ended up this way

The original rationale was not recorded at the time, so this is the observable case for the
current state rather than a reconstruction of intent:

- The design system is deliberately bespoke — olive/cream with a scarce gold accent,
  letterhead broadcast cards, a curated six reactions, no bounce animations. A component
  library's defaults would largely have been overridden rather than used.
- Accessibility was implemented by hand and not trivially: 16 `aria-label`, 10 `role`,
  `aria-expanded`/`haspopup`/`pressed`, a complete slider ARIA set on the voice scrubber,
  `aria-modal` + `aria-labelledby` on the modal, and keyboard navigation in `useMessageNav`.
- Forms are genuinely simple. Two of them, five fields total, with the authoritative
  validation on the server. react-hook-form solves problems these forms do not have.

### The consequence, stated honestly

1. **A hard requirement is unmet.** Whatever the technical merits, §2 was explicit, and
   silently not doing it is the actual problem this record exists to fix.
2. **The hand-rolled a11y is unverified.** Radix's value is not styling, it is correctness in
   the parts that are easy to get subtly wrong — focus trapping and restoration in the modal,
   typeahead and roving tabindex in the menu, `aria-valuetext` semantics on the slider. Those
   are implemented here but no automated check confirms them, so the README's "every contrast
   pairing is WCAG-verified" rests on manual inspection.
3. **Three dependencies claim compliance the code does not honour.** An installed-but-unused
   `react-hook-form` reads worse to a reviewer than an absent one, because it implies the
   requirement was met.

### What compliance would cost

Adopting Radix for the four primitives that want it — dropdown menu, dialog, slider, tooltip
— and wiring react-hook-form + `zodResolver` into `AuthScreen` and `QuietHoursModal`:
**1–3 days**, touching `frontend/src/**` and requiring the accessibility work to be
re-verified afterwards rather than assumed.

### Recommendation

Either adopt Radix for those four primitives, or amend §2 with this rationale — but decide it
explicitly. The deviation is defensible; leaving it undeclared is not.

If the deviation is accepted, add automated accessibility checks (`@axe-core/playwright` or
`jest-axe`) over the login screen, the message thread, and the modal. That is the mitigation
that makes hand-rolled primitives a supportable choice rather than an unmeasured risk.

### Related cleanup

- `react-hook-form` and `@hookform/resolvers` were removed from `frontend/package.json`
  devDependencies in the commit that added this record. They were unimported, and a
  dependency that implies unmet compliance is worse than no dependency.
- **`zod` remains declared as a frontend runtime dependency and is imported nowhere in
  `frontend/src`.** It is left in place deliberately: it sits in the runtime `dependencies`
  tree, and removing it should be a decision made alongside D-01 rather than folded into a
  documentation change. If Radix and react-hook-form are adopted, `zod` becomes used
  (via `zodResolver`) and should stay; if the deviation is accepted, it should go.
