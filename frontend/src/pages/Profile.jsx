import React, { useState, useEffect } from "react";
import { userStore } from "../store/userStore";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import { BACKEND_URL } from "../config";
import { 
  Mail, Code, Terminal, Trophy, 
  ExternalLink, LogOut, ArrowLeft, ShieldCheck, 
  Edit3, Check, Github, Linkedin, Briefcase, Plus, X
} from "lucide-react";

const Profile = () => {
  const { user, setUser } = userStore();
  const navigate = useNavigate();

  // Primary User Info
  const savedEmail = localStorage.getItem("userEmail") || localStorage.getItem("email") || "";
  const initialName = user?.username || localStorage.getItem("userName") || (savedEmail ? savedEmail.split("@")[0] : "Developer");
  const initialEmail = user?.email || savedEmail;
  
  // Editable Bio & Links (Persisted in localStorage)
  const [isEditing, setIsEditing] = useState(false);
  const [headline, setHeadline] = useState(
    localStorage.getItem("profile_headline") || ""
  );
  const [bio, setBio] = useState(
    localStorage.getItem("profile_bio") || ""
  );
  const [github, setGithub] = useState(
    localStorage.getItem("profile_github") || ""
  );
  const [linkedin, setLinkedin] = useState(
    localStorage.getItem("profile_linkedin") || ""
  );

  // Technical Skills
  const [skills, setSkills] = useState(() => {
    const saved = localStorage.getItem("profile_skills");
    if (!saved) return [];
    try {
      const parsed = JSON.parse(saved);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [newSkill, setNewSkill] = useState("");

  // Quiz Stats State
  const [stats, setStats] = useState({
    quizzesCompleted: 0,
    avgScore: "—",
  });

  const activeRoom = localStorage.getItem("roomCode") || "None";
  const userRole =
    user?.role === "admin" || localStorage.getItem("role") === "admin"
      ? "Room Host"
      : "Developer";

  // Load Quiz Results from Backend
  useEffect(() => {
    const fetchResults = async () => {
      const uid = user?.uid || localStorage.getItem("userId") || user?.username;
      if (!uid) {
        setStats({ quizzesCompleted: 0, avgScore: "—" });
        return;
      }

      try {
        const res = await axios.get(`${BACKEND_URL}/results`, {
          params: { userId: uid },
        });
        if (Array.isArray(res.data)) {
          const userResults = res.data.filter((r) => r.userId === uid);
          if (userResults.length > 0) {
            const total = userResults.reduce((acc, curr) => acc + (curr.score || 0), 0);
            const totalQ = userResults.reduce((acc, curr) => acc + (curr.totalQuestions || 1), 0);
            setStats({
              quizzesCompleted: userResults.length,
              avgScore: `${Math.round((total / totalQ) * 100)}%`,
            });
          } else {
            setStats({ quizzesCompleted: 0, avgScore: "—" });
          }
        }
      } catch (_) {
        setStats({
          quizzesCompleted: 0,
          avgScore: "—",
        });
      }
    };
    fetchResults();
  }, [user]);

  // Save updates
  const handleSaveProfile = () => {
    localStorage.setItem("profile_headline", headline);
    localStorage.setItem("profile_bio", bio);
    localStorage.setItem("profile_github", github);
    localStorage.setItem("profile_linkedin", linkedin);
    localStorage.setItem("profile_skills", JSON.stringify(skills));
    setIsEditing(false);
  };

  const addSkill = (e) => {
    e.preventDefault();
    if (newSkill.trim() && !skills.includes(newSkill.trim())) {
      const updated = [...skills, newSkill.trim()];
      setSkills(updated);
      localStorage.setItem("profile_skills", JSON.stringify(updated));
      setNewSkill("");
    }
  };

  const removeSkill = (skillToRemove) => {
    const updated = skills.filter(s => s !== skillToRemove);
    setSkills(updated);
    localStorage.setItem("profile_skills", JSON.stringify(updated));
  };

  const handleLogout = () => {
    localStorage.clear();
    if (setUser) setUser(null);
    window.dispatchEvent(new Event("storage"));
    navigate("/login");
  };

  return (
    <div className="min-h-screen bg-slate-950 text-white p-6 md:p-12 flex flex-col items-center">
      <div className="w-full max-w-4xl space-y-8">
        
        {/* Navigation Bar */}
        <div className="flex items-center justify-between">
          <button
            onClick={() => navigate(-1)}
            className="flex items-center gap-2 text-slate-400 hover:text-white transition-colors text-sm"
          >
            <ArrowLeft size={18} /> Back
          </button>
          <div className="flex gap-3">
            <button
              onClick={() => isEditing ? handleSaveProfile() : setIsEditing(true)}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                isEditing 
                  ? "bg-emerald-600 hover:bg-emerald-700 text-white" 
                  : "bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
              }`}
            >
              {isEditing ? <><Check size={16} /> Save Changes</> : <><Edit3 size={16} /> Edit Profile</>}
            </button>
            <button
              onClick={handleLogout}
              className="flex items-center gap-2 px-4 py-2 bg-red-600/20 hover:bg-red-600/40 text-red-400 border border-red-500/30 rounded-lg text-sm transition-all font-medium"
            >
              <LogOut size={16} /> Logout
            </button>
          </div>
        </div>

        {/* Profile Header Card */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 shadow-xl flex flex-col md:flex-row items-center md:items-start gap-6">
          <div className="w-24 h-24 rounded-2xl bg-gradient-to-tr from-purple-600 to-indigo-600 flex items-center justify-center text-4xl font-bold shadow-lg shadow-purple-500/20">
            {initialName.charAt(0).toUpperCase()}
          </div>
          
          <div className="flex-1 text-center md:text-left space-y-3 w-full">
            <div className="flex flex-col md:flex-row md:items-center gap-2 justify-center md:justify-start">
              <h1 className="text-3xl font-extrabold tracking-tight">{initialName}</h1>
              <span className="inline-flex items-center gap-1 px-3 py-1 bg-purple-500/10 border border-purple-500/30 text-purple-400 text-xs rounded-full font-medium w-fit mx-auto md:mx-0">
                <ShieldCheck size={14} /> {userRole}
              </span>
            </div>

            {isEditing ? (
              <input 
                type="text" 
                value={headline} 
                onChange={(e) => setHeadline(e.target.value)}
                className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-slate-200 focus:outline-none focus:ring-2 focus:ring-purple-500"
                placeholder="Professional Headline"
              />
            ) : headline ? (
              <p className="text-indigo-300 text-sm font-medium">{headline}</p>
            ) : (
              <p className="text-slate-500 text-sm italic">Add a headline via Edit Profile.</p>
            )}

            <p className="text-slate-400 text-xs flex items-center justify-center md:justify-start gap-2">
              <Mail size={14} /> {initialEmail}
            </p>

            {isEditing ? (
              <textarea 
                value={bio} 
                onChange={(e) => setBio(e.target.value)}
                rows={3}
                className="w-full bg-slate-800 border border-slate-700 rounded-lg p-3 text-sm text-slate-300 focus:outline-none focus:ring-2 focus:ring-purple-500"
                placeholder="Write a short developer bio..."
              />
            ) : bio ? (
              <p className="text-slate-300 text-sm leading-relaxed pt-1">{bio}</p>
            ) : (
              <p className="text-slate-500 text-sm italic pt-1">Add a short bio about yourself...</p>
            )}

            {/* Social Links */}
            <div className="flex flex-wrap gap-4 pt-2 justify-center md:justify-start text-xs">
              {isEditing ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full">
                  <input 
                    type="text" 
                    value={github} 
                    onChange={(e) => setGithub(e.target.value)}
                    placeholder="GitHub URL" 
                    className="bg-slate-800 border border-slate-700 rounded px-2.5 py-1 text-slate-200"
                  />
                  <input 
                    type="text" 
                    value={linkedin} 
                    onChange={(e) => setLinkedin(e.target.value)}
                    placeholder="LinkedIn URL" 
                    className="bg-slate-800 border border-slate-700 rounded px-2.5 py-1 text-slate-200"
                  />
                </div>
              ) : github || linkedin ? (
                <>
                  {github && (
                    <a href={github} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 text-slate-400 hover:text-white transition-colors">
                      <Github size={14} /> GitHub <ExternalLink size={12} />
                    </a>
                  )}
                  {linkedin && (
                    <a href={linkedin} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 text-slate-400 hover:text-indigo-400 transition-colors">
                      <Linkedin size={14} /> LinkedIn <ExternalLink size={12} />
                    </a>
                  )}
                </>
              ) : (
                <p className="text-slate-500 italic">No social links added yet.</p>
              )}
            </div>
          </div>
        </div>

        {/* Technical Skills Section */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-slate-200 flex items-center gap-2">
              <Code size={18} className="text-indigo-400" /> Technical Skills & Stack
            </h2>
            {isEditing && (
              <form onSubmit={addSkill} className="flex gap-2">
                <input 
                  type="text"
                  value={newSkill}
                  onChange={(e) => setNewSkill(e.target.value)}
                  placeholder="Add skill (e.g. Docker)"
                  className="bg-slate-800 border border-slate-700 rounded-md px-2.5 py-1 text-xs text-white focus:outline-none focus:ring-1 focus:ring-purple-500"
                />
                <button type="submit" className="p-1.5 bg-indigo-600 hover:bg-indigo-700 rounded-md text-white">
                  <Plus size={14} />
                </button>
              </form>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            {skills.length > 0 ? (
              skills.map((skill) => (
                <span 
                  key={skill}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 border border-slate-700 hover:border-slate-600 rounded-lg text-xs font-mono text-slate-200 transition-colors"
                >
                  {skill}
                  {isEditing && (
                    <button onClick={() => removeSkill(skill)} className="text-slate-400 hover:text-red-400">
                      <X size={12} />
                    </button>
                  )}
                </span>
              ))
            ) : (
              <p className="text-slate-500 text-sm italic">
                No skills added yet. Click Edit Profile to add your stack.
              </p>
            )}
          </div>
        </div>

        {/* Stats Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-2">
            <div className="flex items-center gap-2 text-indigo-400 text-xs font-semibold uppercase tracking-wider">
              <Terminal size={16} /> Active Room
            </div>
            <div className="text-2xl font-mono font-bold text-white">{activeRoom}</div>
            <p className="text-xs text-slate-400">Live collaborative session instance.</p>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-2">
            <div className="flex items-center gap-2 text-purple-400 text-xs font-semibold uppercase tracking-wider">
              <Trophy size={16} /> AI Quizzes Taken
            </div>
            <div className="text-2xl font-bold text-white">{stats.quizzesCompleted}</div>
            <p className="text-xs text-slate-400">Completed screening assessments.</p>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-2">
            <div className="flex items-center gap-2 text-emerald-400 text-xs font-semibold uppercase tracking-wider">
              <Briefcase size={16} /> Assessment Average
            </div>
            <div className="text-2xl font-bold text-emerald-400">{stats.avgScore}</div>
            <p className="text-xs text-slate-400">Calculated across verified test results.</p>
          </div>
        </div>

      </div>
    </div>
  );
};

export default Profile;

