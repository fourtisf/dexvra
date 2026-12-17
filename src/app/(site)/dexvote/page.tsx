import { pageMetadata } from "@/lib/seo";
import { DexVoteFrame } from "@/components/DexVoteFrame";

export const metadata = pageMetadata({
  title: "DexVote",
  description:
    "Vote your token to the top of DexRank. One vote every 60 seconds per person, live rankings, reset every 48 hours.",
  path: "/dexvote",
});

export default function DexVotePage() {
  return <DexVoteFrame />;
}
