/**
 * Turns collection files into what the MCP tools return to a coding agent: compact, self-contained
 * records for the specialized story-review workflows (stories in a collection, discussion threads).
 * Every thread carries enough to find the code it is about (story id, story file, selector, HTML
 * snippet, text, role/name) and says who spoke last. Pure functions; no Node or Storybook imports.
 */
import { isCollectionEntry } from '../../collection-entry';
import { DiscussionNumbering, TargetEvidence } from '../../domain/evidence';
import { Discussion } from '../../domain/discussion';
import type {
  CollectionOverview,
  CollectionDetails,
  StorySummary,
  ThreadSummary,
  ThreadLocation,
  PinMatch,
} from '../../contracts/review';
export type { ThreadSummary, ThreadLocation, PinMatch } from '../../contracts/review';
import type {
  Anchor,
  Author,
  CollectionFile,
  CollectionView,
  Thread,
  ThreadMatch,
  ViewportChoice,
} from '../../collection-file';

/** What the story index knows about a story id. */
export interface StoryInfo {
  title: string;
  name: string;
  /** Story file as Storybook indexes it, e.g. `./src/stories/Header.stories.ts`. */
  importPath: string;
}

/** The part of a Storybook index entry the tools read. */
export interface IndexEntry {
  type?: string;
  title?: string;
  name?: string;
  importPath?: string;
  tags?: string[];
}

/** The renderable stories of an index, by id: no docs entries and no collections (a collection cannot hold a collection). */
export function storiesFromIndex(entries: Record<string, IndexEntry>): Record<string, StoryInfo> {
  const stories: Record<string, StoryInfo> = {};
  for (const [storyId, entry] of Object.entries(entries)) {
    if (entry.type !== undefined && entry.type !== 'story') continue;
    if (!entry.title || !entry.importPath || isCollectionEntry(entry)) continue;
    stories[storyId] = { title: entry.title, name: entry.name ?? storyId, importPath: entry.importPath };
  }
  return stories;
}

/** Story info by id. `undefined` when the story is not in the index (or the index could not be read). */
export type StoryLookup = (storyId: string) => StoryInfo | undefined;

/** Formatting context shared by every summary of one collection. */
export interface FormatContext {
  lookup: StoryLookup;
  /** False when the story index could not be read, so a failed lookup says nothing about the story. */
  indexAvailable?: boolean;
  /** The collection page URL for a collection id. */
  collectionUrl: (collectionId: string) => string;
  /** What a collection page last reported an element thread's target matched (`CollectionStore.threadMatch`). */
  matchOf?: MatchLookup;
}

export type MatchLookup = (collectionId: string, threadId: string) => ThreadMatch | undefined;

const inCollection = (collection: CollectionFile, itemId: string) =>
  collection.items.some((item) => item.id === itemId);

function summarizeStory(item: CollectionFile['items'][number], context: FormatContext): StorySummary {
  const story = context.lookup(item.storyId);
  return {
    itemId: item.id,
    storyId: item.storyId,
    ...(story ? { title: story.title, storyName: story.name, storyFile: story.importPath } : {}),
    ...(!story && context.indexAvailable !== false ? { missing: true as const } : {}),
    ...(item.note ? { note: item.note } : {}),
    ...(item.viewport ? { viewport: viewportValue(item.viewport) } : {}),
    ...(item.position ? { position: { x: item.position.x, y: item.position.y } } : {}),
    ...(item.height === undefined ? {} : { height: item.height }),
  };
}

export type Arrangement = CollectionView;

/** The arrangement used for story instances without saved positions. */
export function arrangementOf(view: CollectionView): Arrangement {
  return view;
}

/** A stored viewport choice the way the tools take it: the viewport's name, or a width in px. */
function viewportValue(choice: ViewportChoice): string | number {
  return 'name' in choice ? choice.name : choice.width;
}

export function describeAnchor(
  anchor: Anchor,
  collection: CollectionFile,
  lookup: StoryLookup,
  match: PinMatch = { state: 'unchecked' },
): ThreadLocation {
  switch (anchor.type) {
    case 'element': {
      const { target } = anchor;
      return {
        type: 'element',
        itemId: anchor.itemId,
        inCollection: inCollection(collection, anchor.itemId),
        storyId: target.storyId,
        title: target.title,
        storyFile: target.importPath,
        selector: target.selector,
        ...(target.role ? { role: target.role } : {}),
        ...(target.name ? { name: target.name } : {}),
        ...(target.context ? { context: target.context } : {}),
        text: target.text,
        html: target.html,
        match,
      };
    }
    case 'story': {
      const story = lookup(anchor.storyId);
      return {
        type: 'story',
        itemId: anchor.itemId,
        inCollection: inCollection(collection, anchor.itemId),
        storyId: anchor.storyId,
        ...(story ? { title: story.title, storyFile: story.importPath } : {}),
        ...(anchor.x !== undefined && anchor.y !== undefined ? { offset: { x: anchor.x, y: anchor.y } } : {}),
      };
    }
    case 'collection':
      return { type: 'collection' };
  }
}

/** Who wrote a thread's last message, and when. */
export function lastMessage(thread: Thread): { author: Author; createdAt: string } {
  const last = Discussion.restore(thread).latest;
  return { author: last.author, createdAt: last.createdAt };
}

export function summarizeThread(
  thread: Thread,
  collection: CollectionFile,
  lookup: StoryLookup,
  matchOf?: MatchLookup,
): ThreadSummary {
  const last = lastMessage(thread);
  const waitingOn = Discussion.restore(thread).waitingOn;
  return {
    collectionId: collection.id,
    threadId: thread.id,
    number: new DiscussionNumbering(collection.threads).number(thread),
    status: thread.status,
    createdAt: thread.createdAt,
    ...(thread.resolvedAt ? { resolvedAt: thread.resolvedAt } : {}),
    lastAuthor: last.author,
    lastMessageAt: last.createdAt,
    ...(waitingOn ? { waitingOn } : {}),
    location: describeAnchor(thread.anchor, collection, lookup, matchOf?.(collection.id, thread.id)),
    messages: thread.messages.map((message, index) => ({
      id: message.id,
      author: message.author,
      body: message.body,
      createdAt: message.createdAt,
      label: `${new DiscussionNumbering(collection.threads).number(thread)}.${index + 1}`,
      sources: message.sources ?? new TargetEvidence(message.anchor ?? thread.anchor).sources(),
      ...(message.anchor ? { anchor: message.anchor } : {}),
    })),
  };
}

export function summarizeOverview(collection: CollectionFile, context: FormatContext): CollectionOverview {
  return {
    collectionId: collection.id,
    name: collection.name,
    ...(collection.description ? { description: collection.description } : {}),
    arrangement: arrangementOf(collection.view),
    ...(collection.viewport ? { viewport: viewportValue(collection.viewport) } : {}),
    url: context.collectionUrl(collection.id),
    updatedAt: collection.updatedAt,
    stories: collection.items.map((item) => summarizeStory(item, context)),
    threadCount: collection.threads.length,
    openThreadCount: collection.threads.filter((thread) => thread.status === 'open').length,
  };
}

export function summarizeCollection(collection: CollectionFile, context: FormatContext): CollectionDetails {
  const { updatedAt, ...overview } = summarizeOverview(collection, context);
  return {
    ...overview,
    createdAt: collection.createdAt,
    updatedAt,
    threads: collection.threads.map((thread) => summarizeThread(thread, collection, context.lookup, context.matchOf)),
  };
}
