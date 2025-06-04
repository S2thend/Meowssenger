// import {sendRequest} from '../../../core/requests_handler'
// import CONSTANTS from '../../../core/configs/constants'
// import config from '../../../core/configs/pulse.confg'
import { useState } from 'react'

export default function SettingsView({ }) {
    const [portSetting, setPortSetting] = useState('')
    const [portResponse, setPortRespones] = useState(null)

    const handleSubmit = async (e) => {
        e.preventDefault()

        // send change port request to backend
        const result = await sendRequest(
            config.BASE_URL + "/api/port",
            {
                method: "PUT",
                body: portSetting
            },
            CONSTANTS.ELECTRON
        )
        console.log(result)

        // set data for display response from backend
        setPortRespones(result)
    }

    return (
        <>
            <form onSubmit={handleSubmit} className="flex items-center space-x-4">
                <input
                    type="text"
                    value={portSetting}
                    onChange={(e) => setPortSetting(e.target.value)}
                    className={`block w-64 p-3 rounded-lg transition duration-200 
                                dark:bg-gray-600 border text-white dark:focus:ring-blue-500 dark:focus:border-blue-500
                                bg-white border  border-transparent text-black focus:ring-pink-500 focus:border-pink-500
                                focus:outline-none focus:ring-2`}
                    placeholder="Enter desired port"
                />
                <button
                    type="submit"
                    className={`w-64 rounded-lg p-3 transition duration-200 
                                dark:bg-gray-700 dark:text-white dark:hover:border-blue-400 dark:focus:border-blue-600
                                bg-white text-black border-2 border-transparent hover:border-pink-400 focus:border-pink-600
                                focus:outline-none focus:ring-0`
                    }
                >
                    Submit
                </button>
            </form>
            {portResponse && <div className="mt-4">{JSON.stringify(portResponse)}</div>}
        </>
    )
}