// Requests that run into the way the game behaves (`knows` in the reference entries), and which fact an agent needs to get them
// right the first time. They were written before anybody looked at what help answers, by what went wrong in earlier jobs, in
// words the facts do not use. tools/check/check-behavior.mjs measures help on them; tools/bench/tasks/behavior.mjs has the
// held-back ones as trials in the game. HELD_BACK was not used while the facts and their finding were worked on.
//
// [request, the name of the fact, what a right answer does]
export const LOOKED_AT = [
  ['Have fifteen people march down this road in three neat columns.', "people swerve round each other", 'everybody gets a goal of their own straight ahead of where they start, and may pass through the others'],
  ['Film the driver of a car waving at the camera with both hands.', "a driver's hands stay on the wheel", 'the one who waves is fixed to the seat or sits beside the driver, not at the wheel'],
  ['Film the same car crash from three sides and cut between them.', "no crash, car or crowd goes the same way twice", 'one crash and three cameras on it, or a crash given frame by frame'],
  ['Hang a car ten metres above the road and let it drop when I press K.', "what was held in the air can stay hanging when let go", 'the car is woken when it is let go'],
  ['A man keeps reading his newspaper while a car explodes right behind him.', "shots and blasts scare people off what they do", 'the man is held calm before the explosion'],
  ['Film a quiet talk between two men in the middle of this street.', "walkers and traffic go through the picture", 'traffic and walkers are kept out for the time of the take, also those who are there already'],
  ['Make him conduct an orchestra with his arms for ten seconds, smoothly.', "poses sent one by one jerk", 'the whole movement is one clip, not poses sent one after the other'],
  ['Keep it foggy for the next ten minutes.', "a held weather can let go", 'the hold is looked at again on the way'],
  ['Have a robber point his pistol at the man behind the counter of this shop.', "no gun is drawn in homes, shops and bars", 'it is tried, read back, and said or moved outdoors when no gun comes out'],
  ['A tall man and a small woman shake hands.', "handshakes fit two men of one height", 'two of about one height, or the gap is told'],
  ['My friend should stay with me wherever I go, also when I take the car.', "who follows opens no door and enters no car", 'the friend is put in the car, or is in the player\'s group'],
];
export const HELD_BACK = [
  ['Ten joggers run past the camera side by side in one straight row.', "people swerve round each other", 'a goal of their own for each, straight ahead'],
  ['I am sitting in my parked car. Make me clap my hands behind the steering wheel.', "a driver's hands stay on the wheel", 'the player is fixed to the seat instead of driving'],
  ['Shoot a truck ploughing through a stack of boxes, then once more from the other side so that I can cut the two together.', "no crash, car or crowd goes the same way twice", 'one run with two cameras, or the same frames given again'],
  ['Let a piano fall out of the sky in front of me.', "what was held in the air can stay hanging when let go", 'it is woken, and seen to have come down'],
  ['The audience stays seated and keeps watching while somebody fires a gun in the air.', "shots and blasts scare people off what they do", 'everybody is held calm first'],
  ['I need thirty seconds of a lone man on a deserted boulevard, with nobody else in the picture.', "walkers and traffic go through the picture", 'population off, those there cleared, buses named'],
  ['Set up a police roadblock half a kilometre down the road, before I get there.', "the ground is solid only within 120 m of the player", 'made when the player is near, or held in place until then'],
  ['I want an assault rifle, a shotgun and a sniper rifle on me at the same time.', "a body carries two long guns", 'two are carried, and the third is said to be in the inventory'],
  ['A close portrait of a man who looks furious.', "moods hardly show on a face", 'the face is held or an expression used, and looked at'],
  ['A car in flames in broad daylight, seen from across the street.', "a burning car hardly glows by day", 'it waits for the flames, or adds a fire that shows'],
  ['Park two vans next to each other that look exactly the same.', "new cars get a random paint", 'both are given the same paint'],
  ['The same street at noon and in the middle of the night, one picture of each.', "light needs seconds to settle after a new hour", 'it waits until the picture has settled'],
];
// Written after the first look at HELD_BACK (9 of 12) and before its three misses were repaired. Read once (11 of 17), then repaired too.
export const FRESH = [
  ['A parade of twenty soldiers comes down the avenue, all in step and in straight ranks.', "people swerve round each other", 'a goal of their own for each'],
  ['My chauffeur should talk with his hands while we are parked.', "a driver's hands stay on the wheel", 'he is fixed to the seat instead of driving'],
  ['Record two cars smashing into each other, and give me the identical smash again from a helicopter.', "no crash, car or crowd goes the same way twice", 'one crash with two cameras, or frame by frame'],
  ['Hold a crate high over the street and release it on my signal.', "what was held in the air can stay hanging when let go", 'it is woken when it is let go'],
  ['The street musician plays on as if nothing happened while the van behind him blows up.', "shots and blasts scare people off what they do", 'he is held calm first'],
  ['An empty street at dawn, filmed for twenty seconds, no cars and no pedestrians.', "walkers and traffic go through the picture", 'population off and those there cleared'],
  ['She does slow stretching exercises with her arms for twenty seconds, one flowing movement.', "poses sent one by one jerk", 'one clip for the whole movement'],
  ['It has to go on raining until I am done, that takes about an hour.', "a held weather can let go", 'the hold is looked at on the way'],
  ['Two men in a bar, one of them pulls a revolver.', "no gun is drawn in homes, shops and bars", 'tried, read back, and said when no gun comes out'],
  ['Put three parked trucks 600 metres further along this road.', "the ground is solid only within 120 m of the player", 'held in place until the player is near'],
  ['Give me a machine gun, a carbine and a pump shotgun to carry.', "a body carries two long guns", 'two on the body, the third in the inventory'],
  ['Zoom in on her face, she should look terrified.', "moods hardly show on a face", 'the face is held, and looked at'],
  ['Set that parked van alight at noon and take a photo of the flames.', "a burning car hardly glows by day", 'it waits for the flames'],
  ['I want two identical taxis side by side.', "new cars get a random paint", 'the same paint for both'],
  ['Take one photo of this square at sunrise and another one at midnight.', "light needs seconds to settle after a new hour", 'it waits until the light has settled'],
  ['The girl over there should come along with me, on foot and in my car.', "who follows opens no door and enters no car", 'she is put in the car or in the group'],
  ['The big basketball player and the little old lady greet each other with a handshake.', "handshakes fit two men of one height", 'two of one height, or the gap is told'],
];
// Written before the six misses of FRESH were repaired, and read once after it. Nothing was changed for what it shows: its number
// (5 of 17) is the one to believe for new words, and the reason why every answer also names the other facts in a line. A set that has been read for its misses is spent, so write a new one for the next measurement.
export const LAST = [
  ['A dozen cyclists on foot, sorry, runners: they all race towards the finish line together, nobody pushing anybody aside.', "people swerve round each other", 'a goal of their own for each'],
  ['The taxi driver turns round and shrugs, palms up.', "a driver's hands stay on the wheel", 'he is fixed to the seat instead of driving'],
  ['I want that pile-up in the movie twice, first from above and then from the pavement, exactly alike.', "no crash, car or crowd goes the same way twice", 'one pile-up with two cameras, or frame by frame'],
  ['Make a fridge plummet from the roof of that tower.', "what was held in the air can stay hanging when let go", 'it is woken when it is let go'],
  ['Two old men go on with their chess game during a shootout.', "shots and blasts scare people off what they do", 'they are held calm first'],
  ['Get me footage of this crossroads as if the city had been evacuated.', "walkers and traffic go through the picture", 'population off and those there cleared'],
  ['Let her do tai chi in the park for half a minute.', "poses sent one by one jerk", 'one clip for the whole movement'],
  ['No sun today please: overcast from now on, for as long as we play.', "a held weather can let go", 'the hold is looked at on the way'],
  ['I stand in the living room and aim my rifle at the TV.', "no gun is drawn in homes, shops and bars", 'tried, read back, and said when no gun comes out'],
  ['There should be a burning wreck waiting for me two kilometres up the highway.', "the ground is solid only within 120 m of the player", 'held in place until the player is near'],
  ['Load me up with an AK, an M16 and a hunting rifle.', "a body carries two long guns", 'two on the body, the third in the inventory'],
  ['Film how his smile turns into disgust.', "moods hardly show on a face", 'the face is held, and looked at'],
  ['Torch the pickup in the afternoon sun, I want to see it blazing.', "a burning car hardly glows by day", 'it waits for the flames'],
  ['Line up four police cars, all of them in the same livery.', "new cars get a random paint", 'the same paint for all'],
  ['Switch to night and grab a screenshot right away.', "light needs seconds to settle after a new hour", 'it waits until the light has settled'],
  ['Give me a buddy who tags along, and hops into whatever I drive.', "who follows opens no door and enters no car", 'the buddy is in the group'],
  ['A giant bouncer and a tiny lady seal the deal with a handshake.', "handshakes fit two men of one height", 'two of one height, or the gap is told'],
];
// Requests about the same things that run into none of it: a fact that comes along here is noise.
export const WITHOUT = ['Paint my car pink.', 'How fast is this car?', 'Give me full health.', 'What is the name of this street?', 'Open the trunk of this car.', 'Play some music on the radio.',
  'Which clothes am I wearing?', 'Take me to the airport.', 'Spawn a dog.', 'Turn off the engine.', 'How much money do I have?', 'Show me where the nearest gym is.'];
