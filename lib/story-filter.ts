interface SearchableStory {
  title: string;
  summary: string;
  keywords: string[];
  eventCount: number;
}

export function filterStories<T extends SearchableStory>(stories: T[], multiOnly: boolean, keyword: string) {
  const query = keyword.trim().toLowerCase();
  return stories.filter((story) => {
    if (multiOnly && story.eventCount <= 1) return false;
    return !query || `${story.title} ${story.summary} ${story.keywords.join(" ")}`.toLowerCase().includes(query);
  });
}
