# Nerd v67 - upload notes

He has not uploaded v66, so this package carries everything that differs from
what is live now (v65). Three files, all in the repo root:

1. `app.js`
   - Undo on the "Mark checked" toast now also clears the stored undo record,
     so Settings stops saying "Last change: marked X checked" after you undo it.
   - KPMG's logo box is 51x36 instead of 68x48, to match the new tile sizes.
2. `styles.css`
   - Every logo tile is 36px tall and sits in the same 51px-wide slot, so company
     names line up down the list. Square logos get a 36x36 box, KPMG gets 51x36.
3. `sw.js`
   - Cache name nerd-v65 -> nerd-v67, so the new files land instead of the old
     ones sitting in the cache.

`index.html` is unchanged from v65; leave it alone.

After uploading, open the site once and hard reload (or close and reopen the
installed app). Data is untouched: no storage key changed and no field moved, so
every company, status, note, reply and backup loads as it is.
