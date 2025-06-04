export default function AppTopNavBar({ isDarkMode, setIsDarkMode, setActiveTab, connectionStatus = 'connected' }) {
    return (
        <div className={`w-screen pl-[64px] lg:pl-6 py-3 flex justify-between items-center transition duration-200 dark:bg-gray-800 bg-white`}>
            {/* Left-aligned div for SSE URL and connection status */}
            <div className="flex items-center">
                <div className={`dark:text-white text-gray-800`}>
                    <div className="flex items-center">
                        <span className="font-medium mr-2">MCP Connection:</span>
                        <span className={`px-2 py-1 rounded-md text-sm ${connectionStatus === 'connected' ? 'bg-green-100 text-green-800' :
                                connectionStatus === 'connecting' ? 'bg-yellow-100 text-yellow-800' :
                                    'bg-red-100 text-red-800'
                            }`}>
                            {connectionStatus || 'disconnected'}
                        </span>
                    </div>
                </div>
            </div>

            {/* Right-aligned div for buttons */}
            <div className="flex items-center space-x-1">
                {/* You can add more nav items here, they'll be aligned right */}
                <button
                    onClick={() => setIsDarkMode(!isDarkMode)}
                    className={`group py-1 px-2 rounded-lg
                            border-2 border-transparent
                            dark:bg-gray-700 dark:text-white dark:hover:border-blue-500
                            dark:hover:text-blue-300 hover:text-pink-600
                            bg-white text-gray-600 hover:border-pink-500`}
                >
                    <div className="flex items-center overflow-hidden relative">
                        <div className={`transition-transform duration-500 ease-in-out dark:rotate-180 rotate-0`}>
                            {isDarkMode ? (
                                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
                                </svg>
                            ) : (
                                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
                                </svg>
                            )}
                        </div>
                        <span className={`overflow-hidden whitespace-nowrap
                                     transition-all duration-300 ease-in-out 
                                     w-0 group-hover:w-auto
                                     opacity-0 group-hover:opacity-100
                                     ml-0 group-hover:ml-2`}>
                            {isDarkMode ? 'Light' : 'Dark'}
                        </span>
                    </div>
                </button>
                <button
                    className={`group px-2 py-1 rounded-lg transition-all duration-300 transform ease-in-out 
                        flex items-center overflow-hidden relative
                        border-2 border-transparent  
                        dark:bg-gray-700 dark:text-white dark:hover:border-blue-500
                        bg-white text-black hover:border-pink-500
                        dark:hover:text-blue-300 hover:text-pink-600
                        `}
                    onClick={() => setActiveTab('settings')}
                >
                    <svg
                        xmlns="http://www.w3.org/2000/svg"
                        className="h-5 w-5 group-hover:[animation:spin_6s_linear_infinite]"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                    >
                        <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={1.3}
                            d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"
                        />
                        <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={1.3}
                            d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
                        />
                    </svg>
                    <span className={`max-w-0 overflow-hidden group-hover:max-w-xs transition-all duration-300 ease-in-out ml-0 group-hover:ml-2`}>
                        Settings
                    </span>
                </button>
            </div>
        </div>
    )
}