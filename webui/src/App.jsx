import { useState, useEffect, useRef, use } from 'react'
import './App.css'
import SettingsView from './views/SettingsView'
import ChatView from './views/ChatView'
import AppTopNavBar from './components/AppTopNavBar'
import ChatHistorySideBar from './components/ChatHistorySideBar'

const DEFAULT_SSE_URL = "http://localhost:5556"

function App() {
  const [isDarkMode, setIsDarkMode] = useState(false)
  const [activeTab, setActiveTab] = useState('chat')

  // Start of chat history sidebar additions
  const [isSidebarOpen, setIsSidebarOpen] = useState(false)


  const [selectedChatId, setSelectedChatId] = useState(crypto.randomUUID().replaceAll("-", ""))

  const [chatMessages, setChatMessages] = useState([
    { type: 'bot', content: `Hello! I'm meow, your AI catssistant. How can I help you today?`, created_time: Date.now() }
  ])

  const [chatHistory, setChatHistory] = useState([])

  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [isDarkMode]);

  // Define your tabs
  const tabs = [
    { id: 'chat', label: 'Chat' },
    { id: 'settings', label: 'Settings' }
  ]

  const [SSEUrl, setSSEUrl] = useState(DEFAULT_SSE_URL);


  return (
    <div className={`flex flex-col items-center justify-start 
      h-screen transition duration-200 overflow-y-hidden
      dark:bg-gray-900 bg-gray-50 w-screen
    `}>
      <AppTopNavBar
        isDarkMode={isDarkMode}
        setIsDarkMode={setIsDarkMode}
        setActiveTab={setActiveTab}
      />
      <div className="flex justify-start w-full">
        {/* a tab bar or something to switch between different views */}
        <div className={`flex w-[80%] max-w-4xl rounded-lg overflow-hidden
           dark:bg-gray-800/30 bg-white/50`}>
          {tabs.map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex-1 py-3 px-4 font-medium transition duration-200 ${activeTab === tab.id ?
                  'bg-transparent text-pink-600 border-b border-pink-500/70 dark:text-blue-400 dark:border-blue-500/70'
                  :
                  'bg-transparent text-gray-500 hover:text-pink-500 border-b border-transparent dark:text-gray-400 dark:hover:text-blue-300'
                }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>


      <div className="flex w-full h-full">
        {/* Conditional rendering based on active tab */}
        {activeTab === 'settings' && (
          <SettingsView
            setSSEUrl={setSSEUrl}
          />
        )}
        {activeTab === 'chat' && (
          <div className="flex w-full">
            <ChatHistorySideBar
              isSidebarOpen={isSidebarOpen}
              setIsSidebarOpen={setIsSidebarOpen}
              selectedChatId={selectedChatId}
              setSelectedChatId={setSelectedChatId}
              setChatMessages={setChatMessages}
              chatHistory={chatHistory}
              setChatHistory={setChatHistory}
            />
            <ChatView
              chatMessages={chatMessages}
              selectedChatId={selectedChatId}
              setChatMessages={setChatMessages}
              chatHistory={chatHistory}
              setChatHistory={setChatHistory}
            />
          </div>
        )}
      </div>
    </div>
  )
}

export default App
