import { createFileRoute } from "@tanstack/react-router";
import { TransferisePreviewPage } from "@/components/transferise/TransferisePreviewPage";
import {
  getTransferiseProductionPreviewStatus,
  getTransferiseProductionPlaces,
  lockTransferiseProductionPreview,
  searchTransferiseProductionPreview,
  unlockTransferiseProductionPreview,
} from "@/search/transferise-production-preview.functions";

const api = {
  places: getTransferiseProductionPlaces,
  unlock: unlockTransferiseProductionPreview,
  lock: lockTransferiseProductionPreview,
  search: searchTransferiseProductionPreview,
};
export const Route = createFileRoute("/transferise-production-preview")({
  loader: async () => getTransferiseProductionPreviewStatus(),
  head: () => ({
    meta: [
      { title: "Transferise production preview — AirportRideFinder" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: TransferiseProductionPreview,
});

function TransferiseProductionPreview() {
  return (
    <TransferisePreviewPage state={Route.useLoaderData()} api={api} environment="production" />
  );
}
