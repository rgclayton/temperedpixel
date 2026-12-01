---
title: Otto
type: engineering
featured: false
placeholder: false
summary: Built when the velocity of the Site Redesign outpaced the coordination around it — a personal work tracker that scans Slack, email, and Teams every morning and surfaces what needs a reply, so nothing gets dropped in the gaps between teams.
year: "2026"
role: Senior Front-End Engineer
tags: [JavaScript, Vanilla JS, Personal Tooling, Automation]
github: https://github.com/rgclayton/otto-app
order: 6
size: tall
tabletSize: normal
image: /projects/otto/cover/otto-cover.png
gallery:
  - src: ../../assets/projects/otto/otto-today.png
    mobile: ../../assets/projects/otto/otto-today-mobile.png
    mobileCrop: [80, 80, 1280, 1280]
    alt: "Otto's Today view: a capacity bar, view tabs and a list of task cards"
    title: Today
    caption: "The one question Otto answers each morning: what needs me now."
    callouts:
      - { x: 30, y: 9.3, label: Capacity, note: "Meeting and task hours against a daily ceiling, in real hours.", box: [2.5, 6.4, 26, 5.8] }
      - { x: 53, y: 15.7, mobileAt: [5.8, 20.8], label: Views, note: "Tasks, follow-ups and review kept as separate views on purpose.", box: [2.5, 13.4, 49, 4.6] }
      - { x: 10.5, y: 49, label: Source line, note: "Each item keeps a trace of where it was captured.", box: [12, 47.2, 22, 5] }
  - src: ../../assets/projects/otto/otto-thisweek.png
    mobile: ../../assets/projects/otto/otto-thisweek-mobile.png
    mobileCrop: [240, 560, 1360, 1200]
    alt: "Otto's This week view: five day columns, each with a load bar and task cards"
    title: This week
    caption: "The week split by day, with each day's load visible at a glance."
    callouts:
      - { x: 8.5, y: 33.5, mobileAt: [18.8, 39.8], label: Day load, note: "A per-day bar, so an overloaded Tuesday is obvious before it happens.", box: [9.5, 31.6, 81, 4.4] }
  - src: ../../assets/projects/otto/otto-weekly-review.png
    mobile: ../../assets/projects/otto/otto-weekly-review-mobile.png
    mobileCrop: [1600, 0, 1120, 1440]
    alt: "The Weekly review panel: closed items, items needing attention, follow-ups owed and meeting load"
    title: Weekly review
    caption: "A step back: what closed, what's aging, and who's still waiting."
    callouts:
      - { x: 59, y: 14, mobileAt: [93.8, 14.2], label: Closed, note: "Finished work stays visible for the review.", box: [60, 12.8, 39, 20.6] }
      - { x: 59, y: 37, mobileAt: [93.8, 37.1], label: Aging, note: "Items open five or more days are flagged by age.", box: [60, 35.6, 39, 16] }
      - { x: 59, y: 55.5, mobileAt: [93.8, 55.5], label: Still owed, note: "Follow-ups stay listed until the person waiting has an answer.", box: [60, 54, 39, 19] }
  - src: ../../assets/projects/otto/otto-about.png
    mobile: ../../assets/projects/otto/otto-about-mobile.png
    mobileCrop: [1600, 0, 1120, 1440]
    alt: "The About Otto panel: what Otto is, getting-started steps and a troubleshooting note"
    title: About
    caption: How Otto works, written into the app itself.
    callouts:
      - { x: 59, y: 25.5, mobileAt: [93.8, 25.5], label: Getting started, note: "Onboarding lives in the app as four short steps.", box: [60, 24, 39, 16.5] }
      - { x: 59, y: 61.7, mobileAt: [93.8, 61.7], label: Feature list, note: "Shows new users every feature they have access to.", box: [60, 60.4, 39, 36] }
---

## Overview

When the velocity of the Site Redesign outpaced the coordination around it, things started falling through the gaps between teams — replies owed, threads stalled, context lost across three inboxes. Otto was the answer I built rather than waited for. It answers one question every morning: what do I owe people, and can I take on more — without digging through Slack, email, and Teams myself to find out. A small static web app paired with an agent skill that scans those three sources and turns anything that needs a follow-up into a task, or a "loop" — a thread that's waiting on my reply.

## What I built

**A capture/display split** — the scanning skill decides what counts as a task or a loop and writes it to a local data file; the app itself (one HTML file, one CSS file, one vanilla JS file — no framework, no build step) only ever reads and renders it. Keeping those responsibilities apart made both sides easier to get right independently.

**A real information architecture, not a single list** — Today, Week, Later, Loops, Teams, Archive, Rejected, and a dedicated Review mode. Loops are kept separate from tasks on purpose: "someone is waiting on me" and "I have work assigned" are different kinds of pressure, and conflating them was the first version's biggest mistake.

**A structural checker, not just a linter** — a small script that walks the rendered markup looking for the failure modes generic tooling misses in a single-file vanilla app: a view with no matching tab, a render function that's never wired into the main render loop, an event handler bound to an element that no longer exists. Syntax checking alone doesn't catch any of that; this does.

## What I learned

Building a tool only I would use removed every excuse to over-engineer it — no framework, no build step, just the smallest thing that could scan three inboxes and tell me the truth about my day. The capture/display split ended up being the one architectural call that made every later change easy: nine times out of ten, a change request turns out to be about how Otto shows what it already knows, not what it's allowed to know in the first place.
