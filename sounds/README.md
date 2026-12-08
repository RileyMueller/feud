# Custom sounds

Put audio files here to replace the built-in sounds, or to add sounds where there are none.
Name each file after a sound slot, for example `strike.mp3` or `faceoffWon.wav`.

The **Setup** page lists every slot, what is playing for each one now, and a ▶ button to test it.
It also warns you about files whose names don't match a slot.

- Supported types: mp3, wav, ogg, m4a, aac, webm, flac, opus
- More specific names win over general ones: `strike-3.mp3` plays for the third strike, and `strike.mp3` for the others.
  The same goes for `buzz-team1` / `buzz-team2`, `roundWin-team1`, `reveal-1` (the top answer), `gameOver-tie`, `roundStart-sudden`, `roundStart-4`, and so on.
- To silence a slot, create an empty file named `<slot>.off`, for example `tick.off`.
- Changes are picked up within 20 seconds, with no restart needed.
- When a new round or game starts, or the title screen is shown, long sounds such as title music are stopped.

Slots: newGame, lobby, roundStart, questionShown, questionHidden, questionSkipped, buzzersOpen, buzz,
faceoffWon, faceoffReset, play, pass, control, reveal, revealQuiet, revealAll, hide, strike, steal,
stealSuccess, stealFail, roundWin, timerStart, tick, timeUp, timerStop, scoreAdjust, gameOver, undo
