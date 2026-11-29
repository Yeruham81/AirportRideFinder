import { createFileRoute } from "@tanstack/react-router";
import { TransferisePreviewPage } from "@/components/transferise/TransferisePreviewPage";
import {
  getTransferisePreviewStatus,
  getTransferisePlaces,
  lockTransferisePreview,
  searchTransferisePreview,
  unlockTransferisePreview,
} from "@/search/transferise-preview.functions";

const api = {
  places: getTransferisePlaces,
  unlock: unlockTransferisePreview,
  lock: lockTransferisePreview,
  search: searchTransferisePreview,
};
export const Route = createFileRoute("/transferise-preview")({
  loader: async () => getTransferisePreviewStatus(),
  head: () => ({
    meta: [
      { title: "Transferise sandbox preview — AirportRideFinder" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: TransferiseSandboxPreview,
});

function TransferiseSandboxPreview() {
  return <TransferisePreviewPage state={Route.useLoaderData()} api={api} />;
}
