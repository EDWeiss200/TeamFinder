import { Route, Routes } from 'react-router-dom'
import Home from './pages/Home/Home.jsx'
import Event from './pages/Event/Event.jsx'
import Teams from './pages/Teams/Teams.jsx'
import Register from './pages/Register/Register.jsx'
import JoinTeam from './pages/JoinTeam/JoinTeam.jsx'
import Signup from './pages/Auth/Signup.jsx'
import Login from './pages/Auth/Login.jsx'
import Profile from './pages/Profile/Profile.jsx'
import OrganizerEvent from './pages/OrganizerEvent/OrganizerEvent.jsx'
import OrganizerDashboard from './pages/Organizer/OrganizerDashboard.jsx'
import OrganizerEventManage from './pages/Organizer/OrganizerEventManage.jsx'
import NotFound from './pages/NotFound/NotFound.jsx'
import './App.css'

function App() {
  return (
    <div className="app">
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/event" element={<Event />} />
        <Route path="/event/:eventId" element={<Event />} />
        <Route path="/teams" element={<Teams />} />
        <Route path="/event/:eventId/teams" element={<Teams />} />
        <Route path="/event/:eventId/join-team" element={<JoinTeam />} />
        <Route path="/events/:eventId/join-team" element={<JoinTeam />} />
        <Route path="/events/:eventId/join" element={<JoinTeam />} />
        <Route path="/register" element={<Register />} />
        <Route path="/event/:eventId/register" element={<Register />} />
        <Route path="/signup" element={<Signup />} />
        <Route path="/login" element={<Login />} />
        <Route path="/profile" element={<Profile />} />
        <Route path="/organizer" element={<OrganizerDashboard />} />
        <Route path="/organizer/events/new" element={<OrganizerEvent />} />
        <Route path="/organizer/events/:eventId" element={<OrganizerEventManage />} />
        <Route path="/organizer/events/:eventId/edit" element={<OrganizerEventManage />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </div>
  )
}

export default App
