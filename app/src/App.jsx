import { BrowserRouter as Router, Navigate, Route, Routes, useParams } from 'react-router-dom';
import PageNotFound from './lib/PageNotFound';
import Layout from './Layout.jsx';
import LiveStatus from '@/components/LiveStatus';
import { ManualLayer } from '@/components/ManualWindow';
import { later } from '@/lib/later';

// Pages
import Landing from './pages/Landing';
import Dashboard from './pages/Dashboard';
import Communications from './pages/Communications';
import AideStations from './pages/AideStations';
import Frequencies from './pages/Frequencies';
import Operators from './pages/Operators';
import Assignments from './pages/Assignments';
import ResourceRequests from './pages/ResourceRequests';
import BibTracker from './pages/BibTracker';
import Races from './pages/Races';
import BibWatch from './pages/BibWatch';
import Configuration from './pages/Configuration';
import PaperForms from './pages/PaperForms';
import BulkEntry from './pages/BulkEntry';
import Review from './pages/Review';
import OfflineStation from './pages/OfflineStation';
import StationStatus from './pages/StationStatus';
import StationUpdates from './pages/StationUpdates';
import TimingReport from './pages/TimingReport';
import EventReport from './pages/EventReport';
import EventSchedule from './pages/EventSchedule';
import Discussion from './pages/Discussion';
import ConOps from './pages/ConOps';
import Documents from './pages/Documents';
import Events from './pages/Events';
import NetControl from './pages/NetControl';
import BibMobile from './pages/BibMobile';
import VolunteerMobile from './pages/VolunteerMobile';
import APIInterface from './pages/APIInterface';
import DataEditor from './pages/DataEditor';
import IssueBulletin from './pages/IssueBulletin';
import Bulletins from './pages/Bulletins';

const Manual = later(() => import('./pages/Manual'), 'The manual');
const IncidentMap = later(() => import('./pages/IncidentMap'), 'The map');

const LayoutWrapper = ({ children, currentPageName }) => (
  <Layout currentPageName={currentPageName}>{children}</Layout>
);

/** A bulletin had a page of its own before. */
const OldBulletin = () => <Navigate to={`/Bulletins?open=${useParams().id}`} replace />;

const AppRoutes = () => {
  return (
    <Routes>
      <Route path="/" element={<LayoutWrapper currentPageName="Landing"><Landing /></LayoutWrapper>} />
      <Route path="/Landing" element={<LayoutWrapper currentPageName="Landing"><Landing /></LayoutWrapper>} />
      <Route path="/Dashboard" element={<LayoutWrapper currentPageName="Dashboard"><Dashboard /></LayoutWrapper>} />
      <Route path="/Communications" element={<LayoutWrapper currentPageName="Communications"><Communications /></LayoutWrapper>} />
      <Route path="/BulkEntry" element={<LayoutWrapper currentPageName="BulkEntry"><BulkEntry /></LayoutWrapper>} />
      <Route path="/OfflineStation" element={<LayoutWrapper currentPageName="OfflineStation"><OfflineStation /></LayoutWrapper>} />
      <Route path="/StationStatus" element={<LayoutWrapper currentPageName="StationStatus"><StationStatus /></LayoutWrapper>} />
      <Route path="/StationUpdates" element={<LayoutWrapper currentPageName="StationUpdates"><StationUpdates /></LayoutWrapper>} />
      <Route path="/Review" element={<LayoutWrapper currentPageName="Review"><Review /></LayoutWrapper>} />
      <Route path="/Configuration" element={<LayoutWrapper currentPageName="Configuration"><Configuration /></LayoutWrapper>} />
      <Route path="/PaperForms" element={<LayoutWrapper currentPageName="PaperForms"><PaperForms /></LayoutWrapper>} />
      <Route path="/IncidentMap" element={<LayoutWrapper currentPageName="IncidentMap"><IncidentMap /></LayoutWrapper>} />
      <Route path="/AideStations" element={<LayoutWrapper currentPageName="AideStations"><AideStations /></LayoutWrapper>} />
      <Route path="/Frequencies" element={<LayoutWrapper currentPageName="Frequencies"><Frequencies /></LayoutWrapper>} />
      <Route path="/Operators" element={<LayoutWrapper currentPageName="Operators"><Operators /></LayoutWrapper>} />
      <Route path="/Assignments" element={<LayoutWrapper currentPageName="Assignments"><Assignments /></LayoutWrapper>} />
      <Route path="/ResourceRequests" element={<LayoutWrapper currentPageName="ResourceRequests"><ResourceRequests /></LayoutWrapper>} />
      <Route path="/Races" element={<LayoutWrapper currentPageName="Races"><Races /></LayoutWrapper>} />
      <Route path="/BibWatch" element={<LayoutWrapper currentPageName="BibWatch"><BibWatch /></LayoutWrapper>} />
      <Route path="/TimingReport" element={<LayoutWrapper currentPageName="BibWatch"><TimingReport /></LayoutWrapper>} />
      <Route path="/RunnerWatch" element={<Navigate to="/BibWatch" replace />} />
      <Route path="/BibTracker" element={<LayoutWrapper currentPageName="BibTracker"><BibTracker /></LayoutWrapper>} />
      <Route path="/EventReport" element={<LayoutWrapper currentPageName="EventReport"><EventReport /></LayoutWrapper>} />
      <Route path="/EventSchedule" element={<LayoutWrapper currentPageName="EventSchedule"><EventSchedule /></LayoutWrapper>} />
      <Route path="/Discussion" element={<LayoutWrapper currentPageName="Discussion"><Discussion /></LayoutWrapper>} />
      <Route path="/ConOps" element={<LayoutWrapper currentPageName="ConOps"><ConOps /></LayoutWrapper>} />
      <Route path="/Documents" element={<LayoutWrapper currentPageName="Documents"><Documents /></LayoutWrapper>} />
      <Route path="/Events" element={<LayoutWrapper currentPageName="Events"><Events /></LayoutWrapper>} />
      <Route path="/NetControl" element={<LayoutWrapper currentPageName="NetControl"><NetControl /></LayoutWrapper>} />
      <Route path="/BibMobile" element={<LayoutWrapper currentPageName="BibMobile"><BibMobile /></LayoutWrapper>} />
      <Route path="/VolunteerMobile" element={<VolunteerMobile />} />
      <Route path="/DataEditor" element={<LayoutWrapper currentPageName="DataEditor"><DataEditor /></LayoutWrapper>} />
      <Route path="/APIInterface" element={<LayoutWrapper currentPageName="APIInterface"><APIInterface /></LayoutWrapper>} />
      <Route path="/Bulletins" element={<LayoutWrapper currentPageName="Bulletins"><Bulletins /></LayoutWrapper>} />
      <Route path="/IssueBulletin" element={<LayoutWrapper currentPageName="Bulletins"><IssueBulletin /></LayoutWrapper>} />
      <Route path="/BulletinView/:id" element={<OldBulletin />} />
      <Route path="*" element={<PageNotFound />} />
    </Routes>
  );
};

function App() {
  // a window of its own beside ECS, open to everybody, also before signing in
  if (/^\/manual\/?$/i.test(window.location.pathname)) return <Manual />;
  return (
    <>
      <Router>
        <AppRoutes />
      </Router>
      <LiveStatus />
      <ManualLayer />
      <div className="ios-top" aria-hidden="true" />
    </>
  )
}

export default App