# TaskNotes Graph

A desktop Obsidian plugin for navigating nested tasks and managing dependencies in [TaskNotes](https://github.com/callumalpass/tasknotes).

![Graph rendered with sample tasks in a browser test](docs/preview.png)

## Install

1. Install and enable TaskNotes in Obsidian. This plugin targets TaskNotes 4.18.0 on Obsidian desktop 1.12.2 or newer.
2. Copy `main.js`, `manifest.json` and `styles.css` to `<vault>/.obsidian/plugins/tasknotes-graph/`.
3. Restart Obsidian and enable **TaskNotes Graph** under **Settings → Community plugins**.
4. Choose **TaskNotes Graph: Open task graph** in the command palette or click the network icon in the ribbon.

## Use

- Select a task and click the eye icon **Focus dependencies**. Purple marks the selected task, gold its prerequisites and blue its dependents. Choose one, two (default), three or all levels. Only explicit dependency links are followed. Search and status filters pause during focus. **Exit focus** restores the previous view, including collapsed groups and zoom.
- **Ready to start** shows unfinished tasks (including in-progress tasks) with no prerequisites or only completed prerequisites. It checks every direct dependency before filtering. Unresolved prerequisites are excluded from ready results. Project membership and dates do not block readiness.
- Solid lines connect parent tasks to subtasks through the TaskNotes projects field. Dashed arrows point from a prerequisite to the task it blocks.
- A gold **Blocked by** badge names the first unfinished prerequisite. Hover for all names. The compact line below the title shows the configured priority and due date when set.
- Select a card for **Edit**, **Subtask**, **Link** and **More**. The first two open TaskNotes dialogs. **+ Task** opens a blank creation dialog.
- Select **Card color** beside Edit to choose a preset, **Custom** for any color or **Auto** for gray when open, blue when in progress and green when done. The graph saves the preset name, hex code or auto setting in the note's `taskGraphColor` property using Obsidian. **Clear color** removes this property. No changes to the TaskNotes plugin are required.
- To make B wait for A, select A, click **Link**, then click B. Escape cancels. To unlink, select B and choose **More → Remove prerequisite**.
- Click a status circle to cycle **Open → In progress → Done → Open**. Other statuses enter at Open. If any of the three statuses are missing, the native TaskNotes toggle is used. Choose a specific status or open the note under **More**. Status and link changes write to your notes immediately through TaskNotes.
- Drag cards to arrange them, drag the background to pan, and scroll to zoom. Use **More → Reset layout** to clear manual positions.
- Shift-click several cards, or hold Shift while dragging a rectangle across the background. **Select** toggles the same controls without a keyboard. Drag a selected card to move the selection together. Escape exits selection mode.
- Select two or more cards, enter a name and choose **Group**. Drag any individual card to resize its group frame automatically. Drag the group label to move all members. Click the label to rename, change the frame color or ungroup. Color changes save immediately. Reset group color restores the theme accent. Each task can belong to one visual group. Regroup moves selected members into a new group and removes empty groups.
- Click the chevron beside a group name to collapse it. Click its summary to expand, or drag the summary to move the group. The state persists across sessions. Counts reflect the active filter. Open includes blocked tasks. The progress bar shows the completed fraction. Internal edges disappear and matching external links merge until expanded.
- Open the graph once after upgrading to establish a baseline. Existing relationships stay as they are. Newly linked subtasks inherit their parent’s group. New dependency links work in either direction when just one endpoint is grouped. Already grouped cards stay where they are. Removing a link does not remove a group member.
- Option-drag (Alt-drag on Windows or Linux) or choose **More → Detach from group** to opt a card out of automatic grouping. To opt back in, select it with another card and group them manually.
- Press Option before or during a drag. A dashed amber border and Detach label preview the result. Release the pointer to confirm or press Escape to cancel and restore the original positions.
- Group names, task paths, relationship history, opt-outs and manual positions are stored in the graph plugin’s data.json within the vault. They do not change TaskNotes projects or dependencies.

![Named group in the sample graph](docs/groups.png)

![Collapsed group with external links](docs/collapsed.png)
- Search keeps connected tasks visible. Use the filter to narrow the graph by status. Click refresh to reload tasks and fit the view.

![Dependency focus](docs/focus.png)

## Scope of v0.4.1

The graph reads non-archived tasks directly from TaskNotes. No Bases file is required. Only links resolving to other visible task records appear as edges. Non-task project notes do not become cards. The Blocked indicator checks for unfinished, resolved prerequisites. It does not evaluate scheduling gaps or specialized dependency types. New dependencies use finish-to-start.

TaskNotes integration uses internal plugin methods. Changes to TaskNotes may require an update. The browser test uses simulated Obsidian and TaskNotes APIs. Check behavior in a test vault before using a new version on important notes.

## Development

The plugin runs directly from the three release files without a build step. Use Node.js and Playwright for the smoke test.

```sh
npm install --no-save --package-lock=false playwright
npx playwright install chromium
node --check main.js
node tests/smoke.js
```

Set `CHROMIUM` to a local Chromium executable if needed. Set `PREVIEW` to save a screenshot of the sample graph. For a GitHub release, attach the three runtime files individually or distribute a ZIP containing the plugin folder.
