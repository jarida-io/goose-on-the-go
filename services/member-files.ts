/**
 * Files written for the member this phone is paired for: replies and notes as sound, and reports
 * handed to the share sheet. They share one folder in the cache, so a sign-out removes them all,
 * including those left by an earlier run of the app.
 */

import { Directory, File, Paths } from 'expo-file-system';

const FOLDER = 'member';

/** An empty file called `name` in the member's folder, replacing one already there. */
export function memberFile(name: string): File {
  const file = new File(Paths.cache, FOLDER, name);
  file.create({ intermediates: true, overwrite: true });
  return file;
}

/** Deletes the folder and all in it. */
export function forgetMemberFiles(): void {
  const folder = new Directory(Paths.cache, FOLDER);
  if (folder.exists) folder.delete();
}
