import CommonAdvancedNavigator, { ScreenComponentType } from "./common-advanced-navigator"

function CommonStackNavigator({ Screen, screenName, initialParams }: { Screen: ScreenComponentType, screenName: string, initialParams?: any }) {
    return <CommonAdvancedNavigator screens={[
        {
            name: screenName,
            component: Screen,
            initialParams
        }
    ]} />
}

export default CommonStackNavigator
