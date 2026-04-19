# Tongits Table

Author: Mark Daniel G. Dacer
Live Version: https://dacer-tongits.netlify.app/

Tongits Table is a browser-based Tongits web app with 1 human player against 2 AI bots. It runs as a static front-end project using HTML, CSS, and JavaScript.

## How To Run

1. Open the project folder:

   ```text
   D:\TONGITS
   ```

2. Open this file in a browser:

   ```text
   index.html
   ```

No build step, package install, or local server is required.

## Project Files

```text
D:\TONGITS
|-- index.html
|-- style.css
|-- main.js
|-- game-logic.js
|-- ai.js
|-- README.md
`-- assets
    |-- card-back.svg
    |-- table-felt.svg
    `-- README.md
```

## Basic Controls

- `Draw Stock`: draw one card from the closed stock pile.
- `Take Discard`: take the top discard when it can legally create a new exposed meld.
- `Lay Meld`: expose the selected legal set or run to the field.
- `Discard`: discard one selected card to end your turn.
- `Tongits`: call Tongits when your hand is empty or fully groupable into legal melds.
- `Call Draw`: call Draw at the start of your turn when eligible.
- `Sort Hand`: sort your hand normally and turn auto grouping off.
- `Auto Group`: toggle private hidden meld/deadwood grouping.
- `Rules`: open the in-app rules panel.
- `New Game`: reset scores and start a fresh game.
- `Restart Round`: restart the current match with a new round.

You can select cards by clicking them. You can also drag a selected card to the discard pile or onto exposed melds for sapaw when legal.

## Bot Options

The top bar lets you set each bot difficulty:

- `Easy`: simple meld and discard logic with more mistakes.
- `Medium`: stronger meld awareness and safer draw/challenge decisions.
- `Hard`: better deadwood management, sapaw timing, and risk assessment.

The two bots also have different tendencies:

- Maya is more aggressive.
- Lito is more patient.

## Card Graphics

Use the `Cards` dropdown in the top bar:

- `Classic`: white card faces.
- `Dark`: dark card faces and backs.

This changes only the card graphics, not the rules or gameplay.

## Rules Implemented

The app follows a Pagat-style strict-open Tongits ruleset:

- 3 players use a standard 52-card deck.
- Dealer receives 13 cards; the other players receive 12.
- Aces are low only.
- Legal melds are:
  - Set: 3 or 4 cards of the same rank.
  - Run: 3 or more consecutive cards of the same suit.
- Sapaw allows adding legal cards to exposed melds.
- A discard pickup must immediately create a new meld with the picked discard and at least two cards from hand.
- A discard pickup cannot be kept hidden in hand.
- A discard pickup cannot be used only for sapaw.
- Draw can be called only at the start of your turn after you have opened.
- Burned or sunog players cannot win stock-exhaustion low-point comparison.

## Discard Pickup Rule

If you take a card from the discard pile, the app forces that card into an exposed field meld:

- If there is only one legal meld, it is exposed automatically.
- If there are multiple legal melds, the app shows a `Required house` choice.
- You cannot discard or continue until that required meld is exposed.

This matches the rule that a discard pickup must create and expose a new house/meld immediately.

## Burn / Sunog

A player is marked sunog/burned if they reach round end without exposing a valid own meld.

In this app:

- Burned players cannot challenge a Draw.
- Burned players cannot win low-point comparison when the stock runs out.
- Burned losers receive a visible +10 app-score burn penalty in the round summary.

## Scoring

Deadwood points:

- Ace: 1
- 2 to 9: face value
- 10, J, Q, K: 10

The app compares lowest possible deadwood after accounting for legal hidden melds in hand. Hidden hand groupings help calculate points, but they do not count as opened melds and do not prevent sunog until exposed.

## Notes

- Sound effects are generated with the browser Web Audio API.
- Animations are handled in CSS and triggered by game events in `main.js`.
- Core rules are kept in `game-logic.js`.
- Bot strategy is kept in `ai.js`.
