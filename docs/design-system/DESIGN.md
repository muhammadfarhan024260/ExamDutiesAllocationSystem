# Design system for the Exam Duties Allocation System (from NAVCORP)

The look and feel of this app is the NAVCORP design system, translated from its Streamlit stylesheet to React Native. The original is in `navcorp-reference/` (read `navcorp.css`, its first 30 lines say what the house rules are). The tokens are in `rn-theme/theme.ts`. Nothing in the app may use a colour, radius or font that is not in that file.

## House rules (kept from NAVCORP)

1. **Navy on white and one cool grey family. Nothing else.** The only colour is navy `#000055`. Greys are the blue-tinted ones in `theme.ts`, never neutral grey.
2. **Flat surfaces, small radii.** 6, 8 or 12. No gradients, no drop shadows on cards. A soft navy shadow is allowed only on a floating menu or sheet.
3. **Motion has a job.** Allowed: a press state, a short fade, smooth screen transitions, snap (magnetic) scrolling for paged content such as the date strip and onboarding, and a gentle entrance of list rows. Not allowed: bounces, parallax, looping or purely decorative animation. Keep every motion under 300 ms and ease out. Respect the system "reduce motion" setting by turning all of it off. This was widened from "press only" at the author's request, after liking BahriHub's feel.
4. **Bundled fonts only.** Geist for text, Big Shoulders Display for the page title, big numbers and the brand name. The phone never downloads a font.
5. **The default button is solid navy and means "go forward".** A caution action (send back, cancel, remove, deactivate) is a red outline and turns solid red when pressed. Never make a caution action solid by default.
6. **Plain language.** Say what the control does. No paragraph under a control to explain it: if a control needs one, fix the control.

## Tokens

| Token | Value | Use |
| --- | --- | --- |
| navy | `#000055` | brand, forward buttons, selected state, page title |
| navy2 | `#15157E` | pressed navy |
| navyInk | `#00002B` | headings below the page title |
| bg | `#F2F3F8` | screen background |
| bg2 | `#E7E9F2` | pressed rows, selected items |
| surface | `#FFFFFF` | cards, forms, inputs |
| line | `#D5D8E6` | 1 px borders and dividers |
| ink | `#101230` | body text |
| muted | `#575C78` | secondary text and labels |
| danger | `#A12622` | caution actions (plus the two extensions below) |

Radii: 6 (chips, tags), 8 (buttons, inputs), 12 (cards, forms, sheets).
Chart series order: `#000055`, `#4B55B8`, `#8D94D4`, `#5F6B7A`, `#B9BDDD`, `#2A2D52`.

## Type

- **Page title:** Big Shoulders Display ExtraBold, uppercase, navy, about 38 pt. One per screen.
- **Section heading:** Geist SemiBold 24 pt, navy ink. **Sub heading:** 19 pt with a 4 px navy bar on its left edge.
- **Body:** Geist 16 pt, line height 24. **Caption and labels:** Geist 13.5 to 14 pt, muted.
- **Numbers:** tabular figures wherever digits line up (hours, duty counts, times). Big numbers use the display face in navy.

**Fonts on a phone need `.ttf` or `.otf` files.** NAVCORP ships `.woff2`, which only works on the web. Get Geist and Big Shoulders Display as TTF (the `@expo-google-fonts` packages for each, or convert the `.woff2` files) and load them with `expo-font` before the first screen shows. Check the exact family names against `fonts` in `theme.ts`.

## Screens and components

- **App bar:** navy, white title in the display face, no shadow. A back arrow and at most one action on the right.
- **Navigation:** bottom tab bar, white surface with a 1 px top line. The selected tab is navy with a 3 px navy bar above the icon. Coordinator tabs: Roster, Staff, Sessions, Reports, More. Staff tabs: My duties, Notices, More.
- **Onboarding:** three or four full-screen steps shown once after the first sign in, one idea per step (what the app does for this role, how a duty looks, how you are told about a change). Navy ground, display-face headline, snap paging with a dot indicator, a "Skip" text button and a solid "Next" that becomes "Get started". Staff and coordinator get their own copy.
- **Account strip** (top of More): a navy panel with the person's name in white and a role chip under it (white text on a chip filled with 16 percent white, 6 radius), like NAVCORP's sidebar.
- **Page header:** small breadcrumb line (muted, dots between parts), the page title, then one short lead sentence in muted text.
- **Buttons:** 48 pt tall, 8 radius, Geist SemiBold. Forward = solid navy. Caution = red outline. Disabled = 45 percent opacity. A button is named after what it does ("Publish roster", "Send back"), never "OK".
- **Inputs:** white, 1.5 px `#B3B8D1` border, 8 radius, 48 pt tall. Focus: navy border and a 3 px ring. Label above, Geist SemiBold 14.
- **Cards and forms:** white surface, 1 px `line` border, 12 radius, 16 to 24 padding.
- **Lists:** rows on white, 1 px dividers, pressed row `bg2`. Duty rows show time and room first, the person second.
- **Chips and tags:** navy fill with white text, 6 radius. A filter that is off is a white chip with a navy outline.
- **Metric tile:** white card, muted label, big number in the display face in navy (duty count, total hours).
- **Empty state:** dashed `#A4A9C9` border, 12 radius, a navy line icon, a bold one-line title and one muted hint line. Never a bare grey message.
- **Toast and banners:** white card, 4 px navy bar on the left. Caution banners use a danger bar.
- **Tooltips and menus:** navy background with white text, 6 radius.
- **Loading:** a thin navy line across the top while the app is busy. A skeleton of the screen only if the wait passes 0.7 seconds, so quick taps never flash.
- **Accessibility:** every control has an accessibility label, touch targets are at least 48 pt, text contrast follows the tokens (do not lighten `muted` or `ink`), the focus ring is visible for keyboard and switch users, and nothing depends on colour alone.

## Two extensions for this app (NAVCORP never needed them)

NAVCORP keeps red for caution actions only. A duty roster has two states that must never be missed, so we extend the rule on purpose and write it down here:

1. **A vacancy** (an unfilled duty) is drawn as a dashed danger outline with the word "Vacant". It must be impossible to scroll past. The CEP requires vacancies to stay clearly visible.
2. **A rule conflict** found by the validator (overlap, unavailable, over the limit) is a danger-coloured line of text under the field, with the plain reason.

Workload status (Low, Balanced, High) uses navy steps, not traffic-light colours: Low is a light navy tint chip, Balanced is solid navy, High is a navy chip with a danger outline. Charts use the chart series above.

## Copy voice

Natural, warm and short, the way you would explain it to a colleague. No em dashes. No ad copy. Use full names for exams and courses, and show times in 24-hour or 12-hour form consistently (pick one in the SRS and keep it).

## When in doubt

Look at how NAVCORP did it in `navcorp-reference/navcorp.css`, find the nearest component, and translate it. If a screen needs something NAVCORP does not have, add it here first, then use it.
