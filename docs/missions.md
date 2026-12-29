# Missions: the game's own, and your own

Two things with nearly the same name: `story` moves the missions the game came with, `mission` plays one that you write.

## The game's own missions

`story.find("the acid lab")` finds a mission by what happens in it, who gives it or where it is, and says its chapter, its
objectives and the mission that comes before it. `story.find({ chapter: 3 })` lists a chapter. `offered: true` means the
story has it on offer now.

`story.start("the acid lab", { confirm: true })` takes the same words. It starts a mission only when one on offer clearly
fits; otherwise it names the ones that do, or says which mission comes first.

`story.way("chapter three")` changes nothing. It says which chapter is on and which missions a jump there would count as
played. `story.jump("chapter three", { confirm: true })` then moves the story there with the game's own jump. A title works
as well. A jump only goes forward.

A changed story stays out of the save. Starting the game again brings the old one back, unless you call
`story.holdSaves(0, { keepStory: true })`. A save that the player makes in the pause menu is theirs and is not held: the
game then keeps the changed story, and the player is told so on the screen.

## A mission of your own

A mission is data. `mission.play(data)` puts its people and cars there, shows the objectives and marks, and goes on when the
script that started it has ended. With `{ stay: true }` it goes on without the agent too: [what stays in the game](resident.md).

```js
const p = await me.pos(), at = (x, y) => [p[0] + x, p[1] + y, p[2]];
await mission.play({
  title: 'Last Delivery', reward: 400, ending: 'The van is home.',
  people: { Marta: { model: 'a_f_x_aa_activewear_casual_mixed_mid_00', at: at(9, 0) } },
  cars: { van: { model: 'burrito', at: at(-12, 14) } },
  stages: [
    { id: 'meet', objective: 'Talk to Marta', goal: { talk: 'Marta' }, after: ['Marta: Take the van to the yard. Quickly.'] },
    { id: 'van', objective: 'Get in the van', goal: { enter: 'van' }, checkpoint: true },
    { id: 'drive', objective: 'Bring the van to the yard', goal: { bring: 'van', to: at(-12, 90) }, fail: { timeS: 60 } },
  ],
});
```

What a stage can ask for (`goal`):

| Goal | The stage is done when |
|---|---|
| `{ reach: place, withinM, in: 'van' }` | the player is there, in that car if one is named |
| `{ enter: 'van' }` | the player sits in it |
| `{ defeat: ['guard', 'boss'] }` | all of them are dead |
| `{ bring: 'van', to: place }` | the car, person or thing is there |
| `{ follow: 'runner', to: place, loseM }` | they have arrived and the player is still with them |
| `{ protect: 'witness', seconds }` | they are alive after that time |
| `{ talk: 'Marta' }`, `{ take: 'bag' }` | the player has come up to them, or picked it up |
| `{ escape: true }` | the police have lost the player |
| `{ wait: seconds }` | the time has gone by |
| `{ choose: { 'Let him go': 'stage id', 'Take him in': 'stage id' } }` | the player has picked an answer |

What ends a try (`fail`): `timeS` (shown as a clock), `dies: ['Marta']`, `seenBy: ['guard']` with `noticeS`, `stars`, `leaves`
(metres). The player's death and losing whoever the goal is about always do. Then the player is back at the last stage with
`checkpoint: true`. `retry: 'start'` goes back to the beginning, `retry: 'none'` ends the mission, `tries` limits them, and
`else: 'stage id'` goes on with another stage in place of a retry.

Before it starts, `mission.check(data)` walks through every answer, every way each stage can fail and the retry after it, with
the same rules. A mission that does not hold together is refused with every problem named. The walk does not know the ground:
whether a place can be reached on foot is only seen in the game.

`mission.status(name)` tells the stage, the objective, the tries and the people in it, from any script. `mission.stop(name)`
ends it and takes away what it put there; a car the player sits in stays. The reward is real money in the save.
