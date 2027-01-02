import AdminPin from "@/components/configuration/AdminPin";
import BackupServer from "@/components/configuration/BackupServer";
import BrandingSettings from "@/components/configuration/BrandingSettings";
import NotificationSettings from "@/components/configuration/NotificationSettings";
import ListSettings from "@/components/configuration/ListSettings";
import SidebarSettings from "@/components/configuration/SidebarSettings";
import IntegrationSettings from "@/components/IntegrationSettings";
import OrphanCheck from "@/components/OrphanCheck";
import { useAuth } from "@/components/PinGate";

/** Settings for this ECS as a whole, not for one event. Admins only; the server checks that too. */
export default function Configuration() {
  const { isAdmin } = useAuth();
  if (!isAdmin) return <div className="min-h-screen bg-gray-950 flex items-center justify-center text-sm text-gray-500">Only admins can open this page.</div>;
  return (
    <div className="min-h-screen bg-gray-950 p-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div><h1 className="text-2xl font-bold text-white">ECS Configuration</h1><p className="text-gray-500 text-sm mt-1">For every event on this server</p></div>
        <BrandingSettings />
        <SidebarSettings />
        <ListSettings />
        <NotificationSettings />
        <IntegrationSettings />
        <BackupServer />
        <AdminPin />
        <OrphanCheck />
      </div>
    </div>
  );
}
