# Changelog

## v0.18.0 (30 Dec 2026)

### Stickers!
- Make one with its own colours and finishes, then use it on any car. Choose Make stickers on the start screen, or Library › Stickers.
- They aren't finished yet, but they work well enough to release.
- Stickers can have a border or two, and Crystal or Sparkle over the whole sticker.
- Make into sticker turns artwork already on your car into a sticker. Right-click it to find this.
- Export a sticker to send to someone, and bring one in with File › Import › Sticker….

### New
- Holographic, on the Spec and Parts tabs: squares, triangles, shards or a smooth rainbow.
- Photoshop files come in much closer to the original, with their overlays, glows, shadows, strokes, fill layers, clipping and groups. Show differences lists anything that doesn't match.
- PSD and GIMP imports are still a work in progress. Feedback is appreciated.
- Blend modes: Overlay, Screen, Soft Light and more, beside Multiply.
- Clip to layer below (Ctrl+Alt+G): a layer shows only inside the one under it.
- Groups can have their own blend and opacity.
- Outline: a line around any shape, in any colour.
- Bands can end square, round, pointed, slanted or notched, and can be changed after you draw them.

### Heads up
- Layers set to Multiply now keep the finish of what's under them, so an older livery that uses Multiply may shine a little differently.

### Fixed
- No more thin bright line where two finishes with different clearcoats meet.
- Reloading after File › New keeps the new livery empty.
- Pit box squares take their colours from an imported Photoshop file.

## v0.17.0 (28 Dec 2026)

### New
- Repeat has a blue arrow on the sheet: swing it to set which way the copies go, and pull it out for more copies.
- Rotating a repeated layer turns each copy where it is, and the line stays put. Hold Alt with the round handle to turn the line too.
- In place, under Rotate: with several layers selected, each one rotates around its own middle.
- If your car has a shared map, it loads by itself with a new template. If you already have a map, you're asked first, and Swap back returns to it.
- Map file, on the Map tab, says where the map came from and whether it's been changed since.
- Find on car (P), on the Map tab: the panel you picked turns pink and the rest go grey, on the sheet and on the car with Live on.
- Linked edges are easier to adjust: click one in the list to open it, or click a handle on the sheet and use the arrow keys. Shift+click an edge to move all of it.
- Match other side: turn it off to adjust a linked edge without changing the other side of the car.
- Hide a linked edge's colours with its eye button when several sit close together.
- Long lists, such as your liveries and Browse maps, have a search box.
- On the Chevrolet SS, Ford Fusion and Toyota Camry, the black tape by the bonnet pins can be cleared on the Parts tab, so your paint shows there.

### Fixed
- Repeats with lots of copies, and very detailed shapes, no longer lag while you change them.
- SVG pictures come in at the right size.
- Centreline points can be adjusted after they're placed, and linked edges follow.
- Number and sponsor boxes are labelled, and use the same colours on every car.
- Messages about Live, saving and the backup folder go away once the problem is fixed.

## v0.16.0 (27 Dec 2026)

### New
- A new look!
- Layers and Properties share one pane beside the car, settings are in cards that fold away, and tools are in named groups with new icons and shorter tooltips.
- Use the cog above Layers to choose the layout. Layers and Properties can sit side by side, and either one can be closed to give the car more room.
- The Parts tab replaces Car extras. Mirrors, door handles and other small parts can each have their own colour, finish, carbon or sparkle.
- Group panels, on the Map tab: panels that belong together, such as the mirrors, are filled together and show on the Parts tab as one part.
- Place a part, on the Map tab: show where a loose part sits on the car, and it matches the paint there.
- Linked edges can be lined up more closely. Drag the handle where two colours meet until they match on the car.
- Panels you haven't named show a big number, so they're easier to tell apart in the sim.
- File › Preferences has your customer number, folders, theme and accent colour.
- Choose a templates folder in Preferences, and Open blank template… will open in that folder.
- File › Import has a line for each kind of file, and Edit all can import a colour palette.
- Eight more patterns: Geometric, Shards, Bubbles, Diamonds, Nuts, Capsules, Leaves and Beetles.

### Heads up
- Some older liveries may look slightly different: text, logos and shapes that cross a linked edge may shift a little.

### Fixed
- Fixed how text, logos and shapes are calculated across linked edges, so they keep their shape.
- On the Spec tab, the reset arrow takes a layer's own finish off, so it follows its colour again.
- With Live on, the car is matte while the Map tab is open, so the map's colours are easier to see.
- Save to iRacing tries again if another program is using the paint file.
- Linking an edge that crosses the centreline no longer makes a second link on top.
- Turn is now called Rotate.

## v0.15.0 (24 Dec 2026)

### New
- Share map… sends your map to our GitHub as a pull request, so you need a free GitHub account. It shows in Browse maps once it's been reviewed.
- Shared maps now have a review page for the people who approve them, with Live to check a map on the car.

### Fixed
- If an older copy of your library has items that are missing from it now, Overspray shows them when it opens, so you can put them back or delete them.
- Browse maps always shows the latest shared maps.
- With Live on and the map on the car, the Map tab's sheet no longer shows the car's copy underneath.
- The start screen stays centred when you resize the window.

## v0.14.0 (24 Dec 2026)

### New
- Text, logos, flags, pictures and shapes on the Spec tab: what you add there changes only the shine, never the paint. A logo moves and resizes as one, and a double-click picks one part of it.
- Turn off parts, Trim, Continue across edges and Mirrored work on the Spec tab too.
- Patterns on the Spec tab: open Library › Patterns, pick one, click its panels, then give it any finish. Fade out blends it into the finish underneath.
- Patterns can fade along the car, on Paint and Spec. Turn on the pattern's fade, choose Along the car, then click panels and set an arrow for the way it fades.
- The list on the Spec tab has a Delete button for anything that's only in the shine.

### Fixed
- Car gradient is easier to set up: click the panels, click Set direction, then click where the arrow starts and where it points. The window tells you what to do next, and Help › Tutorials › Gradients follows the same steps.
- Mirrored is now a switch under Place in Properties, the same on Paint and Spec.

## v0.13.0 (24 Dec 2026)

### New
- Carbon: on the Spec tab, pick a colour or layer and turn on Carbon, for a twill or forged weave over any finish. It has Size and Contrast, and Show in paint shades the weave into the paint too. For bare carbon, use near-black paint with a little Show in paint.
- Each panel's weave sits at its own slight angle, so it looks like a separate piece. For twill, turn on Weave across panels to run it from panel to panel wherever the car's map has linked edges.
- Library › Logos keeps the ready-made logos in one place. Click one to change its colours and add it to your livery.
- The Overspray logo is in there: the logo and name together, just the name, or just the logo.

### Fixed
- Pictures and text made much smaller stay smooth instead of going jagged.
- With Live on, changing Sparkle's Brightness on the Spec tab now updates the paint on the car straight away.

## v0.12.0 (24 Dec 2026)

### New
- Patterns: open Library › Patterns, pick one, then click the panels to put it on. There are seven: Hex camo, Blobby, Confetti, Blobby small, Ringed circles, Animals and Amoeba.
- A pattern carries on from panel to panel wherever the car's map has linked edges. On a car without them, it still paints each panel but doesn't line up between them.
- A pattern is a layer of its own. In Properties you can change its colour, size, turn and position, swap it for another, add or remove panels, fade it, or use Reverse to colour the gaps instead of the shapes.
- After an update, an orange What's new button opens the change notes. Update now opens them for you.

## v0.11.1 (24 Dec 2026)

### Fixed
- Continue across edges keeps text and pictures whole around tight curves. Letters are no longer cut or doubled, and artwork isn't cut off part way across the next panel. It can also carry on to the panels after that, where it reaches their edges.
- Dragging with Continue across edges on is much smoother, most of all on computers with a graphics card.
- Dragging or bending text and pictures that have a shadow is smoother. The shadow hides while you move them and comes back when you let go.
- With Continue across edges on, a shadow now falls in the right place on the next panel.
- The box around curved text fits closely, without the empty space at each end.

## v0.11.0 (23 Dec 2026)

### New
- Bend a picture or text into an arc: select it, then pull the blue dot at the bottom up or down. The ends stay where they are. Double-click the dot to make it straight again. Pictures also have the Curve slider in Properties › Look, as text does.
- Fill panel (G) puts every panel you click into one layer, so there's no need to merge them afterwards. Press G again to start a new layer, for example for another colour. To make the panels separate layers again, use Properties › Shape › Split.
- Whole panels picked in the Spec tab share one area in the same way.

## v0.10.0 (23 Dec 2026)

### New
- Paint helmets and suits: open iRacing's Helmet or Driver Suit template and Overspray sets itself up for it. Save to iRacing puts the file in the right place, then tells you how to see it in iRacing. iRacing changed its helmet in December 2026, so helmets painted before then need painting again on the new template.
- With a helmet or suit open, the Spec tab is hidden, and Car setup greys out what's only for cars.
- With a suit open, Car extras says which gloves are the driver's and which are the pit crew's.

### Fixed
- The Driver Suit template shows its lines properly, instead of as dots.
- Suits are saved at 1024 px, the size of iRacing's template.

## v0.9.0 (22 Dec 2026)

### New
- Resize several layers together: select a group, or several layers, and drag any white corner. Everything keeps its proportions and spacing, and the opposite corner stays where it is.

## v0.8.0 (22 Dec 2026)

### New
- The Library has a Flags tab with 306 flags. Search for a country and click its flag to add it. With a name plate or pitboard selected, the flag is sized to fit it. The Flags tab needs the internet, but a flag you've added stays with your livery.
- Turn off parts of a logo, flag or other picture, such as everything but the stars on the New Zealand flag. Select the picture, open Properties › Shape › Turn off parts…, then click a part or drag a box around several. It stays one picture, and you can turn the parts back on later. Works best on pictures with flat colours.

## v0.7.0 (22 Dec 2026)

### New
- Car extras has name plates for more cars: the Porsche 992.2 Cup, Chevrolet SS and Renault Clio. To add them to a livery you've already made, open that livery, then use File › Open blank template… and pick the same car's template file. Your layers and colours stay as they are.
- A name plate's Background can be Colour, Livery or See-through. See-through is clear glass on the car, with the driver's name and anything you put on the plate still showing. The sheet shows a checkerboard there.
- Car extras has the headlight tape on the Porsche 992.2 Cup. Added to an existing livery the same way.
- Car extras are tiles, with bigger swatches that line up. Click a swatch to choose its colour. Click the name of a pitboard, name plate or headlight to select it and add things to it.

### Fixed
- A Gloss base coat with its finish sliders moved now looks the same on the car as in the Finish panel.
- Renaming a panel no longer breaks Continue across edges for the layers on it.
- Map mode no longer stops with an error on a panel that has no outline.

## v0.6.0 (18 Dec 2026)

### New
- Car extras: click a colour's name to open the colour picker right under it. The colour box beside the name is gone. The pitboard and name plate keep theirs, as their colour is the background for what you add on them.
- Car extras marks a square that isn't found on the car with a *, and a note says it may only show in a session or may not be used.

### Fixed
- Templates drawn with very faint lines now show their panel lines.
- The start screen always opens centred, instead of off to one side.

## v0.5.0 (17 Dec 2026)

### New
- File › Export › Library downloads your whole library (pictures, shapes, sets and palettes) as one file, and File › Open › Library file… brings one in, so you can keep a copy or move your library to another browser. Only what isn't in your library yet is added.
- The library is saved a new way: each picture is kept on its own, so there's no longer an 80-picture limit and Overspray starts faster. Your library moves over by itself the first time you open this version.

### Fixed
- A click outside the Library, Palettes, About, What's new or Keyboard shortcuts closes it.
- The Library's tabs fit on one row: Draw a shape, Shape from an SVG file and Picture from a file are now at the bottom, across from Close.

## v0.4.2 (14 Dec 2026)

### Fixed
- A livery whose pictures point to a website no longer fetches them: those pictures stay blank, and a message says to bring them in again from a file.
- Error messages stay until you close them with their ×, and several can show at once, one under the other. Messages are narrower and wrap onto more lines.
- Opening Overspray no longer loads the page a second time about ten seconds later.

## v0.4.0 (12 Dec 2026)

### New
- Need it done? He's the one!

## v0.3.4 (12 Dec 2026)

### Fixed
- A picture that can't be loaded (you're offline, or the website it came from took it down) now stays in the livery, blank, instead of disappearing. Opening the livery says which pictures are missing.
- Opening a broken TGA that claims an impossible size now says so, instead of crashing the tab.
- Review: Merge only takes the map you looked at. If the submission changed after you opened it, GitHub refuses and you review it again.

## v0.3.3 (11 Dec 2026)

### Fixed
- Nothing changes in the app this time: this release only updates how new versions are made and published.

## v0.3.2 (6 Dec 2026)

### Fixed
- Live no longer makes editing lag. It waits until you pause, sends what's on screen first, then the high-quality paint and the spec map a few seconds later.
- Live on the Spec tab sends the spec map straight away, without the paint.
- An edit made just before closing the tab is now saved.
- Two tabs saving at the same moment can no longer drop a livery from File > Open.
- Review only lists map submissions that hold a single map, and says so plainly when a merge works but your fixes don't save.
- Icon credit links in Help > About only open web addresses.

## v0.3.1 (4 Dec 2026)

### Fixed
- Help > What's new… now shows these notes inside Overspray instead of opening GitHub.
- Finish preview: the ball now reflects Spa-Francorchamps, shot in iRacing, in place of the placeholder photo.
- The start-up screen's title no longer flashes in a different font: the font comes with the app, and the title shows as soon as the page does.
- Getting set up tutorial: the steps to open your car in iRacing now match iRacing's menus.

## v0.3.0 (28 Nov 2026)

### New
- Flip: Left/Right and Top/Bottom buttons under FLIP in PLACE, and in Edit > Flip, for images, shapes and text.
- Finishes: new presets based on the Gabir Motors spec tool, plus Flat, Candy and Velvet.
- Finish preview: the ball now reflects a race track, so finishes are easier to judge.
- Loading popup while the app starts up.
- Help > What's new opens these change notes.

### Fixed
- Spec maps no longer go matte in iRacing: clearcoat starts at 0 in every finish.
- Spec map is saved as 24-bit, as iRacing asks.
- Live: writes only the files that changed, keeps "on car" layers out of the spec map, writes TGAs bottom row first, and shows an amber warning when another app changed a file.
- The page no longer gets stuck half loaded.
- Tutorials open any hidden boxes they need, and say how to reopen a window you closed.
- Left/Right and Top/Bottom now have a capital on both words.
- Overspray checks for a new version every 5 minutes instead of 30.
