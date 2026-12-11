import { DashboardGrid } from "@/components/DashboardGrid";
import { TopLine } from "@/components/Shell";

// No page title of its own: the home page shows the layout's default, "Green Bull".
// (A layout's title template applies only to pages in child folders.)
export default function DashboardPage() {
  return (
    <>
      <TopLine title="Dashboard">
        <p className="text-ink-3">Prices not connected yet (step 9).</p>
      </TopLine>
      <main className="flex-1 px-(--grid-pad-x) py-(--grid-pad-y)">
        <DashboardGrid />
      </main>
    </>
  );
}
