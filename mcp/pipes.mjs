// Which game a session speaks to. A game listens on a pipe by name: the user's on "auteur", Auteur's own on "auteur-own"
// (whatever starts it sets AUTEUR_PIPE for it). So both can run, and a session always knows whose game it changes.
import fs from 'node:fs';

const at = name => '\\\\.\\pipe\\' + name;
export const nameOf = pipe => String(pipe).replace(/^.*[\\/]/, '');
export const USERS = at('auteur'), OWN = at('auteur-own');
// A session that was given a pipe (test games, the simulator) has that one only.
export const given = () => process.env.AUTEUR_PIPE || null;
export const whose = pipe => (pipe === OWN ? 'own' : pipe === USERS ? 'user' : 'other');

// The names of the pipes there are, read without opening one; null when Windows does not say.
export const pipesUp = () => { try { return fs.readdirSync('//./pipe/'); } catch { return null; } };
export const isUp = (pipe, up = pipesUp()) => !!up?.includes(nameOf(pipe));
// Whether a game listens that this session would speak to.
export const gameIsUp = () => { const up = pipesUp(); return (given() ? [given()] : [USERS, OWN]).some(p => isUp(p, up)); };
