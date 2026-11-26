import { Navigate, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { Card } from "./components/Ui";
import { useI18n } from "./state/i18n";
import AdminPage from "./pages/Admin";
import BookingDetailPage from "./pages/BookingDetail";
import BookingPage from "./pages/Booking";
import BookingsPage from "./pages/Bookings";
import Catalog from "./pages/Catalog";
import Dashboard from "./pages/Dashboard";
import DocumentsPage from "./pages/Documents";
import FinancePage from "./pages/Finance";
import PartnerPortalPage from "./pages/PartnerPortal";
import ProfilePage from "./pages/Profile";
import ProposalsPage from "./pages/Proposals";
import PublicProposalPage from "./pages/PublicProposal";
import RoadshowPage from "./pages/Roadshow";
import TeamPage from "./pages/Team";
import TelegramDemoPage from "./pages/TelegramDemo";
import VenueDetailPage from "./pages/VenueDetail";

function NotFoundCard() {
  const { tr } = useI18n();
  return (
    <Card className="text-center">
      <h1 className="text-lg font-bold">{tr("Sahifa topilmadi", "Страница не найдена", "Page not found")}</h1>
    </Card>
  );
}

export default function App() {
  return (
    <Routes>
      {/* Loginsiz ommaviy CFO tasdiqlash oynasi */}
      <Route path="p/:shareToken" element={<PublicProposalPage />} />

      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="login" element={<Navigate to="/" replace />} />
        <Route path="register" element={<Navigate to="/" replace />} />
        <Route path="venues" element={<Catalog />} />
        <Route path="venues/:id" element={<VenueDetailPage />} />
        <Route path="proposals" element={<ProposalsPage />} />
        <Route path="roadshow" element={<RoadshowPage />} />
        <Route path="booking" element={<BookingPage />} />
        <Route path="bookings" element={<BookingsPage />} />
        <Route path="bookings/:id" element={<BookingDetailPage />} />
        <Route path="telegram-bot" element={<TelegramDemoPage />} />
        <Route path="finance" element={<FinancePage />} />
        <Route path="documents" element={<DocumentsPage />} />
        <Route path="team" element={<TeamPage />} />
        <Route path="profile" element={<ProfilePage />} />
        <Route path="partner" element={<PartnerPortalPage />} />
        <Route path="admin" element={<AdminPage />} />
        <Route path="*" element={<NotFoundCard />} />
      </Route>
    </Routes>
  );
}
